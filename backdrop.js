import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';

import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export function blurredWallpaper(monitorIndex) {
    const {x, y, width, height} = Main.layoutManager.monitors[monitorIndex];
    const actor = new Clutter.Actor({visible: false, x, y, width, height});
    Main.uiGroup.add_child(actor);
    const backgrounds = new Background.BackgroundManager({container: actor, monitorIndex, controlPosition: false});
    const effect = new Shell.BlurEffect({mode: Shell.BlurMode.ACTOR});
    actor.add_effect(effect);
    return {actor, effect, destroy: () => {
        backgrounds.destroy();
        actor.destroy();
    }};
}
