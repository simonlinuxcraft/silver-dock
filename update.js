import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';

import * as Config from 'resource:///org/gnome/shell/misc/config.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as MessageTray from 'resource:///org/gnome/shell/ui/messageTray.js';
import * as ModalDialog from 'resource:///org/gnome/shell/ui/modalDialog.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';

import {luma} from './colors.js';
import {setVertical} from './compat.js';
import {newer, plainNotes, settled} from './version.js';

const API = 'https://api.github.com/repos/simonlinuxcraft/silver-dock/releases/latest';
const RAW = 'https://raw.githubusercontent.com/simonlinuxcraft/silver-dock';
const DOWNLOADS = 'https://github.com/simonlinuxcraft/silver-dock/releases/download/';
const DAY = 24 * 60 * 60;
const AUTO_WAIT = 3;
const MAX_SIZE = 20 * 1024 * 1024;
const BAR_WIDTH = 380;
const WELCOME_WAIT = 5;

Gio._promisify(Soup.Session.prototype, 'send_async');
Gio._promisify(Soup.Session.prototype, 'send_and_read_async');
Gio._promisify(Gio.InputStream.prototype, 'read_bytes_async');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');
Gio._promisify(Gio.Subprocess.prototype, 'communicate_utf8_async');

export class Updater {
    constructor(ext) {
        this._ext = ext;
        this._settings = ext.settings;
        this._session = new Soup.Session({timeout: 30, user_agent: 'silver-dock'});
        this._alive = new Gio.Cancellable();
        this._state = {phase: 'idle'};
        this._settings.set_boolean('update-request', false);
        this._settings.connectObject(
            'changed::update-request', () => {
                if (!this._settings.get_boolean('update-request'))
                    return;
                this._settings.set_boolean('update-request', false);
                this._source?.destroy();
                this.open();
            },
            'changed::updates', () => this._schedule(60), this);
        this._schedule(60);

        const version = ext.metadata['version-name'];
        if (this._settings.get_boolean('intro') && this._settings.get_string('update-seen') !== version) {
            this._welcome = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, WELCOME_WAIT, () => {
                this._welcome = 0;
                this._settings.set_string('update-seen', version);
                this._notify(_('Welcome to Silver Dock %s').format(version), _('Have a look at the designs and colors.'),
                    [[_('Appearance'), () => this._looks()]], () => this._looks());
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _looks() {
        this._settings.set_boolean('update-looks', true);
        this._ext.openPreferences();
    }

    _schedule(seconds) {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, seconds, () => {
            this._timer = 0;
            this._schedule(60 * 60);
            this._daily();
            return GLib.SOURCE_REMOVE;
        });
    }

    async _daily() {
        const mode = this._settings.get_string('updates');
        const since = GLib.get_real_time() / 1e6 - this._settings.get_int64('update-checked');
        if (mode === 'off' || since >= 0 && since < DAY || this._busy() || this._dialog || !this._installable())
            return;
        await this._check();
        const {phase, release} = this._state;
        if (this._alive.is_cancelled() || this._dialog || release?.version === this._settings.get_string('update-skip'))
            return;
        if (mode === 'auto') {
            if (phase === 'available' && settled(release.dates, Date.now(), AUTO_WAIT))
                await this._install();
            if (this._state.phase === 'done' && !this._alive.is_cancelled() && !this._dialog)
                this._notify(_('Silver Dock %s is installed').format(release.version),
                    _('It starts with your next login.'), [[_('Log Out'), () => this._logOut()]]);
        } else if (phase === 'available') {
            this._notify(_('Silver Dock %s is available').format(release.version), _('Click to see what is new.'), [
                [_('Update'), () => this.open()],
                [_('Skip this version'), () => this._settings.set_string('update-skip', release.version)],
            ]);
        }
    }

    _notify(title, body, actions, activate = () => this.open()) {
        this._source?.destroy();
        const source = this._source = new MessageTray.Source({title: this._ext.metadata.name,
            iconName: 'software-update-available-symbolic'});
        source.connect('destroy', () => {
            if (this._source === source)
                this._source = null;
        });
        Main.messageTray.add(source);
        const notification = new MessageTray.Notification({source, title, body});
        notification.connect('activated', activate);
        actions.forEach(([label, action]) => notification.addAction(label, action));
        source.addNotification(notification);
    }

    _busy() {
        return ['checking', 'downloading', 'installing'].includes(this._state.phase);
    }

    _installable() {
        const {dir} = this._ext;
        const home = GLib.build_filenamev([global.userdatadir, 'extensions', this._ext.uuid]);
        if (dir.get_path() !== home || !global.settings.get_boolean('allow-extension-installation'))
            return false;
        const info = file => file.query_info('standard::is-symlink,id::filesystem', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
        const disk = file => info(file).get_attribute_string('id::filesystem');
        try {
            if (info(dir).get_is_symlink() || disk(dir) !== disk(Gio.File.new_for_path(`${global.userdatadir}/.`)))
                return false;
            const children = [...dir.enumerate_children('standard::name,standard::is-symlink',
                Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null)];
            return !children.some(child => child.get_is_symlink() || child.get_name() === '.git');
        } catch (e) {
            console.warn(`Silver Dock: ${e.message}`);
            return false;
        }
    }

    _onDisk() {
        if (!this._ext.dir.get_child('schemas/gschemas.compiled').query_exists(null))
            return '0';
        const [, bytes] = this._ext.dir.get_child('metadata.json').load_contents(null);
        return JSON.parse(new TextDecoder().decode(bytes))['version-name'];
    }

    _set(state) {
        this._state = state;
        this._render();
    }

    async _json(url) {
        const message = Soup.Message.new('GET', url);
        const bytes = await this._session.send_and_read_async(message, GLib.PRIORITY_LOW, this._cancel);
        if (message.status_code === Soup.Status.NOT_FOUND)
            return null;
        if (message.status_code !== Soup.Status.OK)
            throw new Error(`HTTP ${message.status_code}`);
        return JSON.parse(new TextDecoder().decode(bytes.get_data()));
    }

    async _run(phase, work) {
        const cancel = this._cancel = new Gio.Cancellable();
        this._set({...this._state, phase, error: null, share: 0});
        try {
            await work();
        } catch (e) {
            if (this._alive.is_cancelled())
                return;
            if (cancel.is_cancelled()) {
                this._set({phase: 'idle'});
                return;
            }
            console.warn(`Silver Dock: update failed (${e.message})`);
            this._set({...this._state, phase: 'error', failed: this._state.phase, error: e.message});
        }
    }

    _check() {
        return this._run('checking', async () => {
            const latest = await this._json(API);
            const version = latest?.tag_name.replace(/^v/, '');
            const installed = this._onDisk();
            if (!latest || !newer(version, installed)) {
                this._checked({phase: installed === this._ext.metadata['version-name'] ? 'current' : 'done',
                    release: {version: installed}});
                return;
            }
            const metadata = await this._json(`${RAW}/${encodeURIComponent(latest.tag_name)}/metadata.json`);
            if (metadata?.uuid !== this._ext.uuid || metadata['version-name'] !== version)
                throw new Error(`release ${latest.tag_name} does not match its metadata.json`);
            const asset = latest.assets.find(({name}) => name === `silverdock-v${version}.zip`);
            const sha256 = asset?.digest?.match(/^sha256:([0-9a-f]{64})$/)?.[1];
            if (!sha256 || !asset.browser_download_url.startsWith(DOWNLOADS) || !(asset.size > 0 && asset.size <= MAX_SIZE))
                throw new Error(`release ${latest.tag_name} has no usable ZIP`);
            const fits = metadata['shell-version'].includes(Config.PACKAGE_VERSION.split('.')[0]);
            this._checked({phase: fits ? 'available' : 'unfit', release: {version, sha256, size: asset.size,
                url: asset.browser_download_url, notes: plainNotes(latest.body ?? ''),
                dates: [latest.published_at, asset.updated_at]}});
        });
    }

    _checked(state) {
        this._settings.set_int64('update-checked', Math.floor(GLib.get_real_time() / 1e6));
        this._set(state);
    }

    _install() {
        return this._run('downloading', async () => {
            const {release} = this._state;
            const bytes = await this._download(release);
            if (GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA256, bytes) !== release.sha256)
                throw new Error('checksum mismatch');
            this._cancel.set_error_if_cancelled();
            if (!this._installable())
                throw new Error('not an installation of this user');
            this._set({...this._state, phase: 'installing', share: 1});
            await this._unpack(bytes);
            if (this._onDisk() !== release.version)
                throw new Error('the new version did not arrive');
            this._set({phase: 'done', release});
        });
    }

    async _download({url, size}) {
        const message = Soup.Message.new('GET', url);
        const stream = await this._session.send_async(message, GLib.PRIORITY_DEFAULT, this._cancel);
        if (message.status_code !== Soup.Status.OK)
            throw new Error(`HTTP ${message.status_code}`);
        const data = new Uint8Array(size);
        let got = 0;
        for (;;) {
            const chunk = await stream.read_bytes_async(16 * 1024, GLib.PRIORITY_DEFAULT, this._cancel);
            const length = chunk.get_size();
            if (!length)
                break;
            if (got + length > size)
                throw new Error('download larger than announced');
            data.set(chunk.get_data(), got);
            got += length;
            this._set({...this._state, share: got / size});
        }
        return new GLib.Bytes(data.subarray(0, got));
    }

    async _unpack(bytes) {
        const work = GLib.build_filenamev([global.userdatadir, `silver-dock-update-${GLib.uuid_string_random()}`]);
        const zip = Gio.File.new_for_path(GLib.build_filenamev([work, 'silverdock.zip']));
        zip.get_parent().make_directory(null);
        try {
            await zip.replace_contents_bytes_async(bytes, null, false, Gio.FileCreateFlags.PRIVATE, null);
            const launcher = new Gio.SubprocessLauncher({
                flags: Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE});
            launcher.setenv('XDG_CACHE_HOME', work, true);
            const process = launcher.spawnv(['gnome-extensions', 'install', '--force', zip.get_path()]);
            const [, stderr] = await process.communicate_utf8_async(null, null);
            if (!process.get_successful())
                throw new Error(stderr?.trim() || 'gnome-extensions install failed');
        } finally {
            try {
                zip.delete(null);
                zip.get_parent().delete(null);
            } catch (e) {
                console.log(`Silver Dock: ${e.message}`);
            }
        }
    }

    _logOut() {
        this._close();
        Gio.DBus.session.call('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager',
            'Logout', new GLib.Variant('(u)', [0]), null, Gio.DBusCallFlags.NONE, -1, null, (bus, result) => {
                try {
                    bus.call_finish(result);
                } catch (e) {
                    console.log(`Silver Dock: ${e.message}`);
                }
            });
    }

    open() {
        if (this._dialog)
            return;
        const dialog = new ModalDialog.ModalDialog({styleClass: 'silver-dock-update'});
        this._paint(dialog);
        this._dialog = dialog;
        this._shown = null;
        dialog.connect('destroy', () => {
            if (this._dialog === dialog)
                this._dialog = null;
        });
        if (!this._installable())
            this._state = {phase: 'foreign'};
        else if (!this._busy() && !['available', 'done'].includes(this._state.phase))
            this._check();
        this._render();
        if (!dialog.open()) {
            this._dialog = null;
            dialog.destroy();
        }
    }

    _close() {
        const dialog = this._dialog;
        this._dialog = null;
        dialog?.close();
    }

    _paint(dialog) {
        const {bg, border} = this._ext.dialogColors();
        this._bg = bg;
        this._fg = luma(bg) > 120 ? '28, 29, 33' : '235, 237, 242';
        dialog.contentLayout.get_parent().set_style(
            `background-color: rgb(${bg}); color: rgb(${this._fg}); border: ${border};`);
    }

    _page() {
        const {phase, release, error, failed} = this._state;
        const version = release?.version;
        const running = _('You have version %s.').format(this._ext.metadata['version-name']);
        const close = {label: _('Close'), action: () => this._close(), key: Clutter.KEY_Escape};
        const later = {...close, label: _('Later')};
        const cancel = {label: _('Cancel'), key: Clutter.KEY_Escape, action: () => {
            this._cancel.cancel();
            this._close();
        }};
        switch (phase) {
        case 'checking':
            return {title: _('Looking for updates'), text: running, buttons: [cancel]};
        case 'available':
            return {title: _('Silver Dock %s is available').format(version), text: running, notes: release.notes,
                small: _('Free software, provided as is and without warranty, as far as the law allows. You install it at your own risk.'),
                buttons: [later, {label: _('Update'), action: () => this._install(), default: true}]};
        case 'downloading':
            return {title: _('Updating to %s').format(version), text: _('Downloading'), bar: true, buttons: [cancel]};
        case 'installing':
            return {title: _('Updating to %s').format(version), text: _('Installing'), bar: true,
                buttons: [{...close, label: _('Hide')}]};
        case 'done':
            return {title: _('Silver Dock %s is installed').format(version), icon: 'object-select-symbolic',
                text: _('It starts with your next login. Save your work before you log out.'),
                buttons: [later, {label: _('Log Out'), action: () => this._logOut(), default: true}]};
        case 'unfit':
            return {title: _('Silver Dock %s does not fit').format(version),
                text: _('It does not support GNOME %s. Your version stays.').format(Config.PACKAGE_VERSION), buttons: [close]};
        case 'foreign':
            return {title: _('No updates from here'), text: _('This Silver Dock comes from a package, an administrator or a source folder, update it there.'),
                buttons: [close]};
        case 'error':
            return {title: _('The update did not work'), icon: 'dialog-warning-symbolic', small: error,
                text: failed === 'installing' ? _('Try again, or install the ZIP by hand.')
                    : _('Nothing was changed. Check your connection and try again.'),
                buttons: [close, {label: _('Try Again'), default: true,
                    action: () => this._check()}]};
        default:
            return {title: _('Silver Dock is up to date'), icon: 'object-select-symbolic', text: running, buttons: [close]};
        }
    }

    _render() {
        const {phase, share} = this._state;
        if (!this._dialog)
            return;
        if (this._shown !== phase) {
            const progress = this._shown === 'downloading' && phase === 'installing';
            this._shown = phase;
            this._fill(this._page(), progress);
        }
        if (!this._bar)
            return;
        const {scale_factor: scale} = St.ThemeContext.get_for_stage(global.stage);
        this._bar.ease({width: Math.round(BAR_WIDTH * scale * share), duration: 200, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        this._percent.text = `${Math.round(share * 100)} %`;
    }

    _label(text, style, opacity = 255) {
        const label = new St.Label({text, style_class: style, opacity});
        label.clutter_text.line_wrap = true;
        label.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        label.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        return label;
    }

    _fill({title, text, icon = 'software-update-available-symbolic', notes, small, bar, buttons}, full) {
        const content = this._dialog.contentLayout;
        content.destroy_all_children();
        this._bar = null;

        const head = new St.BoxLayout({style_class: 'silver-dock-update-head'});
        head.add_child(new St.Icon({icon_name: icon, icon_size: 32, style_class: 'silver-dock-update-icon',
            y_align: Clutter.ActorAlign.CENTER, style: `color: rgb(${this._fg}); background-color: rgba(${this._fg}, 0.12);`}));
        const texts = new St.BoxLayout({x_expand: true, y_align: Clutter.ActorAlign.CENTER});
        setVertical(texts, true);
        texts.add_child(this._label(title, 'silver-dock-update-title'));
        texts.add_child(this._label(text, null, 200));
        head.add_child(texts);
        content.add_child(head);

        if (notes) {
            const box = new St.BoxLayout();
            setVertical(box, true);
            box.add_child(this._label(notes, null));
            content.add_child(new St.ScrollView({child: box, style_class: 'silver-dock-update-notes',
                hscrollbar_policy: St.PolicyType.NEVER, style: `background-color: rgba(${this._fg}, 0.07);`}));
        }
        if (bar) {
            const {scale_factor: scale} = St.ThemeContext.get_for_stage(global.stage);
            const track = new St.Widget({style_class: 'silver-dock-update-track', width: BAR_WIDTH * scale,
                y_align: Clutter.ActorAlign.CENTER, style: `background-color: rgba(${this._fg}, 0.18);`});
            this._bar = new St.Widget({style_class: 'silver-dock-update-track', width: full ? BAR_WIDTH * scale : 0,
                style: `background-color: rgb(${this._fg});`});
            track.add_child(this._bar);
            this._percent = new St.Label({style_class: 'silver-dock-update-percent', y_align: Clutter.ActorAlign.CENTER});
            const row = new St.BoxLayout({style_class: 'silver-dock-update-progress'});
            row.add_child(track);
            row.add_child(this._percent);
            content.add_child(row);
        }
        if (small)
            content.add_child(this._label(small, 'silver-dock-update-small', 170));

        this._dialog.clearButtons();
        let focus = null;
        for (const info of buttons) {
            const button = this._dialog.addButton(info);
            button.add_style_class_name('silver-dock-update-button');
            button.set_style(info.default ? `background-color: rgb(${this._fg}); color: rgb(${this._bg});`
                : `background-color: rgba(${this._fg}, 0.14); color: rgb(${this._fg});`);
            button.connect('notify::hover', () => button.ease({opacity: button.hover ? 210 : 255, duration: 100}));
            if (!focus || info.default)
                focus = button;
        }
        if ([ModalDialog.State.OPENED, ModalDialog.State.OPENING].includes(this._dialog.state))
            focus.grab_key_focus();
    }

    destroy() {
        this._alive.cancel();
        this._cancel?.cancel();
        if (this._timer)
            GLib.source_remove(this._timer);
        if (this._welcome)
            GLib.source_remove(this._welcome);
        this._settings.disconnectObject(this);
        this._session.abort();
        if (this._source) {
            this._settings.set_int64('update-checked', 0);
            this._source.destroy();
        }
        this._close();
    }
}
