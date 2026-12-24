/* ============================================================================
 * RED engine — input.js
 * One unified input state for keyboard (PC) and touch buttons (iPad).
 *
 *   input.left/right/crouch/jumpHeld  held states (polled by the sim)
 *   input.jumpPressed/dashPressed     edge-triggered, cleared by main.js
 *   events: onPause, onAnyAction (for audio unlock), onPress(action, el)
 *           — onPress lets main.js fire the flame-burst effect on buttons.
 *
 * Touch buttons use Pointer Events with capture, so holding ◀ while tapping
 * JUMP with another finger (multi-touch) works on iPad Safari.
 * ============================================================================ */
(function (global) {
    "use strict";

    function createInput(handlers) {
        handlers = handlers || {};
        var input = {
            left: false, right: false, crouch: false, jumpHeld: false,
            jumpPressed: false, dashPressed: false
        };
        var keysHeld = {};
        var touchHeld = {};
        var destroyed = false;

        function syncFromKeys() {
            input.left = !!(keysHeld.KeyA || keysHeld.ArrowLeft || touchHeld.left);
            input.right = !!(keysHeld.KeyD || keysHeld.ArrowRight || touchHeld.right);
            input.crouch = !!(keysHeld.KeyS || keysHeld.ArrowDown || keysHeld.ControlLeft || touchHeld.crouch);
            input.jumpHeld = !!(keysHeld.KeyW || keysHeld.ArrowUp || keysHeld.Space || touchHeld.jump);
        }
        function notify(action, el) {
            if (handlers.onPress) handlers.onPress(action, el);
            if (handlers.onAnyAction) handlers.onAnyAction(action);
        }

        function onKeyDown(e) {
            if (e.repeat) { if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].indexOf(e.code) >= 0) e.preventDefault(); return; }
            var gameKeys = ["KeyA", "KeyD", "KeyW", "KeyS", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space", "ShiftLeft", "ShiftRight", "KeyJ", "KeyK", "KeyL", "ControlLeft"];
            if (gameKeys.indexOf(e.code) >= 0) e.preventDefault();
            keysHeld[e.code] = true;

            if (e.code === "Space" || e.code === "KeyW" || e.code === "ArrowUp") {
                if (!input.jumpHeld) { input.jumpPressed = true; notify("jump", null); }
            }
            if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "KeyK" || e.code === "KeyJ") {
                input.dashPressed = true;
                notify("dash", null);
            }
            if (e.code === "KeyP" || e.code === "Escape") {
                if (handlers.onPause) handlers.onPause();
            }
            if (e.code === "KeyR") {
                if (handlers.onRestart) handlers.onRestart();
            }
            if (e.code === "KeyM") {
                if (handlers.onMute) handlers.onMute();
            }
            syncFromKeys();
        }
        function onKeyUp(e) {
            // stop Space/Enter keyup from activating a focused (hidden) button
            if (e.code === "Space" || e.code === "ArrowUp" || e.code === "ArrowDown") e.preventDefault();
            keysHeld[e.code] = false;
            syncFromKeys();
        }
        function onBlur() {
            keysHeld = {};
            touchHeld = {};
            syncFromKeys();
            input.jumpHeld = false;
        }

        // ---- touch / pointer buttons: bind any [data-action] element ----
        var bound = [];
        function bindButtons(root) {
            var els = (root || document).querySelectorAll("[data-action]");
            Array.prototype.forEach.call(els, function (el) {
                var action = el.getAttribute("data-action");
                function down(e) {
                    e.preventDefault();
                    try { el.setPointerCapture(e.pointerId); } catch (err) { /* older Safari */ }
                    el.classList.add("is-down");
                    touchHeld[action] = true;
                    if (action === "jump") { input.jumpPressed = true; }
                    if (action === "dash") { input.dashPressed = true; }
                    if (action === "pause" && handlers.onPause) handlers.onPause();
                    notify(action, el);
                    syncFromKeys();
                }
                function up(e) {
                    el.classList.remove("is-down");
                    if (touchHeld[action]) {
                        touchHeld[action] = false;
                        syncFromKeys();
                    }
                }
                function cancel() { up(); }
                el.addEventListener("pointerdown", down);
                el.addEventListener("pointerup", up);
                el.addEventListener("pointercancel", cancel);
                el.addEventListener("lostpointercapture", up);
                el.addEventListener("contextmenu", function (e) { e.preventDefault(); });
                bound.push({ el: el, down: down, up: up, cancel: cancel });
            });
        }

        function clearEdge() {
            input.jumpPressed = false;
            input.dashPressed = false;
        }

        function destroy() {
            if (destroyed) return;
            destroyed = true;
            global.removeEventListener("keydown", onKeyDown);
            global.removeEventListener("keyup", onKeyUp);
            global.removeEventListener("blur", onBlur);
            bound.forEach(function (b) {
                b.el.removeEventListener("pointerdown", b.down);
                b.el.removeEventListener("pointerup", b.up);
                b.el.removeEventListener("pointercancel", b.cancel);
                b.el.removeEventListener("lostpointercapture", b.up);
            });
        }

        global.addEventListener("keydown", onKeyDown);
        global.addEventListener("keyup", onKeyUp);
        global.addEventListener("blur", onBlur);

        return {
            state: input,
            bindButtons: bindButtons,
            clearEdge: clearEdge,
            syncFromKeys: syncFromKeys,
            destroy: destroy,
            keysHeld: keysHeld
        };
    }

    var Input = { createInput: createInput };
    global.RedInput = Input;
})(typeof window !== "undefined" ? window : this);
