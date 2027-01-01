import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import {BRIGHT, INK} from './colors.js';

export function shellCss({bg, fg, border, light}, radius, shadow, alpha) {
    const shade = shadow ? `0 3px 8px rgba(0, 0, 0, ${0.3 * alpha})` : 'none';
    const ink = light && alpha >= 0.5;
    const text = ink ? INK : BRIGHT;
    const solid = light && !ink ? fg : bg;
    const line = border.replace(/[\d.]+\)$/, a => `${parseFloat(a) * alpha})`);
    const surface = `background-color: rgba(${bg}, ${alpha}); border: ${line}; border-radius: ${radius}px; box-shadow: ${shade}; color: rgb(${text});`;
    const chip = `background-color: rgba(${fg}, 0.1); color: rgb(${text});`;
    const hover = `background-color: rgba(${text}, 0.12); color: rgb(${text});`;
    const active = `background-color: rgb(${fg}); color: rgb(${bg});`;
    const states = s => [`${s}:hover`, `${s}:focus`, `${s}:active`, `${s}:selected`].join(', ');
    const behind = parts => ['second', 'lower'].flatMap(place =>
        parts.map(part => `.message:${place}-in-stack${part}`)).join(', ');
    return `
.popup-menu-content, .candidate-popup-content, .quick-toggle-menu, .modal-dialog, .osd-window, .switcher-list,
.workspace-switcher, .resize-popup, .screenshot-ui-panel, .notification-banner, .app-folder-dialog,
.search-section-content, #dash .dash-background, .dash-label, .window-caption { ${surface} }
.app-folder-dialog { background-color: rgb(${solid}); }
.quick-toggle-menu { ${chip} border: none; border-radius: 12px; box-shadow: none; }
.popup-menu-boxpointer, .candidate-popup-boxpointer { -arrow-background-color: transparent; -arrow-border-color: transparent; }
.popup-menu-item, .popup-inactive-menu-item, .popup-menu-arrow, .popup-menu-icon { color: rgb(${text}); }
.popup-menu-content StLabel, .popup-menu-content StIcon, .quick-toggle-menu StLabel, .quick-toggle-menu StIcon,
.modal-dialog StLabel, .modal-dialog StIcon, .notification-banner StLabel, .notification-banner StIcon { color: rgb(${text}); }
${states('.popup-menu-item')}, .popup-menu-item:checked { ${hover} }
.popup-sub-menu { ${chip} }
.popup-separator-menu-item .popup-separator-menu-item-separator { background-color: rgba(${fg}, 0.25); }
.quick-toggle, .quick-toggle-has-menu, .quick-settings .icon-button, .quick-settings .button,
.quick-toggle-has-menu .quick-toggle-menu-button, .message, .events-button, .world-clocks-button, .weather-button,
.message-list-clear-button, .calendar .pager-button, .modal-dialog .modal-dialog-button-box .modal-dialog-button,
.notification-button, .quick-toggle-menu .icon-button, StEntry { ${chip} }
.quick-toggle-has-menu .quick-toggle, .quick-toggle-has-menu .quick-toggle-menu-button { background-color: transparent; }
${states('.message.notification-banner')}, .message.notification-banner { ${surface} }
.calendar, .datemenu-calendar-column, .message .message-header, .calendar .calendar-day, .calendar .calendar-day-heading,
.calendar .calendar-week-number { background-color: transparent; background-gradient-direction: none; }
.calendar .calendar-day:hover, .calendar .calendar-day:focus, .calendar .calendar-day:selected { ${hover} }
.calendar .calendar-month-header .calendar-month-label, .calendar .calendar-month-header .pager-button { ${chip} }
.modal-dialog .modal-dialog-button-box .modal-dialog-button:focus, .calendar .calendar-day:focus,
.quick-toggle:focus, .quick-settings .icon-button:focus { box-shadow: inset 0 0 0 2px rgba(${text}, 0.6); }
${['.quick-toggle', '.quick-settings .icon-button', '.message', '.events-button', '.world-clocks-button',
        '.weather-button', '.message-list-clear-button', '.calendar .pager-button', '.datemenu-today-button',
        '.notification-button', '.quick-toggle-menu .icon-button',
        '.modal-dialog .modal-dialog-button-box .modal-dialog-button'].map(states).join(', ')} { ${hover} }
.quick-toggle:checked, .quick-toggle-has-menu:checked, .calendar .calendar-day.calendar-today,
.modal-dialog .modal-dialog-button-box .modal-dialog-button:default, .toggle-switch:checked { ${active} }
.quick-toggle-has-menu:checked .quick-toggle, .quick-toggle-has-menu:checked .quick-toggle-menu-button {
    background-color: transparent; color: rgb(${bg}); }
.quick-toggle:checked StLabel, .quick-toggle:checked StIcon, .quick-toggle-has-menu:checked StLabel,
.quick-toggle-has-menu:checked StIcon, .calendar .calendar-day.calendar-today StLabel,
.modal-dialog .modal-dialog-button-box .modal-dialog-button:default StLabel { color: rgb(${bg}); }
.quick-toggle-has-menu .quick-toggle-separator { background-color: rgba(${text}, 0.25); }
.quick-toggle-has-menu:checked .quick-toggle-separator { background-color: rgba(${bg}, 0.25); }
.quick-toggle-menu .header .icon { background-color: rgba(${fg}, 0.2); }
.quick-toggle-menu .header .icon.active { ${active} }
.toggle-switch { background-color: rgba(${fg}, 0.25); }
.toggle-switch:checked .handle { background-color: rgb(${bg}); }
.slider, .osd-window .level { color: rgb(${fg}); -barlevel-background-color: rgba(${fg}, 0.25);
    -barlevel-active-background-color: rgb(${fg}); }
.datemenu-today-button, .datemenu-today-button .day-label, .datemenu-today-button .date-label,
.calendar-month-label, .calendar .calendar-day, .calendar .calendar-day-heading, .calendar .calendar-week-number,
.message .message-title, .message .message-body, .message .message-source-title, .message .event-time,
.events-title, .event-summary, .event-time, .world-clocks-header, .weather-header, .no-events-title,
.message-list-placeholder, .quick-toggle-title, .quick-toggle-subtitle,
.message-dialog-title, .message-dialog-description, .run-dialog-description, .prompt-dialog-description,
.dialog-list-title, .dialog-list-item-title, .dialog-list-item-description, .quick-toggle-menu .header .title,
.quick-toggle-menu .header .subtitle, .device-subtitle, .bt-menu-placeholder, .message-media-control { color: rgb(${text}); }
.quick-toggle:checked .quick-toggle-title, .quick-toggle:checked .quick-toggle-subtitle { color: rgb(${bg}); }
.message .message-header, .message .message-header .message-source-title, .message .message-header .event-time,
.message .message-source-icon, .events-button .no-events-title, .events-button .event-placeholder,
.events-button StLabel, .world-clocks-button StLabel, .weather-button StLabel { color: rgb(${text}); }
${['.message .message-header .message-close-button', '.message .message-header .message-expand-button',
        '.message-notification-group .message-collapse-button'].map(s => `${s}, ${states(s)}`).join(', ')} { ${hover} }
.switcher-list .item-box { background-color: transparent; color: rgb(${text}); }
.switcher-list .item-box:selected, .switcher-list .item-box:highlighted { ${hover} }
StBoxLayout.silver-dock-previews, StBoxLayout#panel.silver-dock-tray-flyout { ${surface} }
.silver-dock-previews .silver-dock-preview-title, .silver-dock-previews .silver-dock-preview-close,
#panel.silver-dock-tray-flyout .panel-button, #panel.silver-dock-tray-flyout .system-status-icon { color: rgb(${text}); }
.silver-dock-previews .silver-dock-preview:hover, .silver-dock-previews .silver-dock-preview-close:hover { ${hover} }
.quick-toggle, .quick-toggle-has-menu, .message, .events-button, .world-clocks-button, .weather-button, .popup-sub-menu,
.modal-dialog .modal-dialog-button-box .modal-dialog-button { border-radius: 12px; border: none; box-shadow: none; }
.message.notification-banner { border: ${line}; border-radius: ${radius}px; box-shadow: ${shade}; }
.osd-window, .dash-label, .window-caption { border-radius: ${radius}px; }
.screenshot-ui-type-button, .screenshot-ui-show-pointer-button { ${chip} }
${['.screenshot-ui-type-button', '.screenshot-ui-show-pointer-button'].map(states).join(', ')} { ${hover} }
.screenshot-ui-type-button:checked, .screenshot-ui-show-pointer-button:checked { ${active} }
${behind(['', ' StLabel', ' StIcon', ' .message-header .message-source-title', ' .message-header .event-time',
        ' .message-title', ' .message-body', ' .message-header .message-source-icon', ' .message-header .message-close-button',
        ' .message-header .message-expand-button', ' .notification-button'])} { color: transparent; background-color: transparent; }
${behind([' StIcon', ' .message-header .message-source-icon'])} { icon-size: 1px; }
${behind([''])} { border-bottom: 2px solid rgba(${fg}, 0.25); }
StEntry:focus { box-shadow: inset 0 0 0 2px rgba(${text}, 0.6); }
StEntry StLabel.hint-text { color: rgba(${text}, 0.7); }
.user-icon, .user-icon StIcon { color: rgb(${text}); }
#overviewGroup { background-color: rgb(${bg}); }
`;
}

export class ShellColors {
    constructor() {
        this._css = null;
        this._file = null;
    }

    paint(colors, radius, shadow, alpha) {
        this._set(shellCss(colors, radius, shadow, alpha));
    }

    clear() {
        this._set(null);
    }

    _set(css) {
        if (css === this._css)
            return;
        this._css = css;
        const theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
        const old = this._file;
        this._file = null;
        try {
            if (css !== null) {
                const file = Gio.File.new_for_path(GLib.build_filenamev(
                    [GLib.get_user_runtime_dir(), `silver-dock-${GLib.uuid_string_random()}.css`]));
                file.replace_contents(css, null, false, Gio.FileCreateFlags.NONE, null);
                this._file = file;
                theme.load_stylesheet(file);
            }
        } catch (e) {
            console.warn(`Silver Dock: ${e.message}`);
        }
        if (old) {
            theme.unload_stylesheet(old);
            old.delete_async(GLib.PRIORITY_DEFAULT, null, null);
        }
    }
}
