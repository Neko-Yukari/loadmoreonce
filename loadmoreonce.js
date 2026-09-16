/*!
 * loadmoreonce — import several sideload mod zips in one go.
 *
 * ModLoaderGui's "add sideload mod" picker only accepts exactly one file
 * (`loadAndAddMod()` rejects when `files.length !== 1`). This mod patches the
 * already-loaded GUI at runtime, so no rebuild or replacement of ModLoaderGui
 * is needed:
 *
 *   1. the sideload file input gets the `multiple` attribute
 *   2. `Gui.loadAndAddMod` is wrapped so the selected files are imported
 *      SEQUENTIALLY — `IndexDBLoader.addMod()` reads and rewrites the complete
 *      mod list for every file, so overlapping writes would silently drop
 *      entries
 *   3. a per-file summary is written back into the GUI result field
 *
 * Only the ModLoaderGui file input is touched (the game has other file inputs,
 * e.g. save import, which must stay single-file).
 */
(function () {
    'use strict';

    var TAG = '[loadmoreonce]';
    var FILE_FIELD = 'AddMod_I';
    var RESULT_FIELD = 'AddMod_R';
    var MAX_RETRY = 240;
    var RETRY_DELAY = 250;

    function log() {
        var args = Array.prototype.slice.call(arguments);
        console.log.apply(console, [TAG].concat(args));
    }

    function guiInstance() {
        return window.modLoaderGui;
    }

    /**
     * The mod manager form lives either in the top document or in a GM_config
     * frame. Returns null when the frame is not reachable.
     */
    function guiDocument(gui) {
        var frame = gui && gui.gui && gui.gui.frame;
        if (frame && frame !== document) {
            try {
                var doc = frame.contentDocument || frame;
                if (doc && typeof doc.querySelector === 'function') return { doc: doc, isFrame: doc !== document };
            } catch (e) {
                /* cross-origin frame: ignore */
            }
        }
        return { doc: document, isFrame: false };
    }

    /**
     * Enable multi-select on the sideload picker only. The game has other file
     * inputs (save import), so outside the GUI frame we match the field id and
     * never fall back to "any file input".
     */
    function allowMultiple(gui) {
        var found = guiDocument(gui);
        var doc = found.doc;
        var input = doc.querySelector('#MyConfig_field_' + FILE_FIELD);
        if (!input && found.isFrame) input = doc.querySelector('input[type="file"]');
        if (!input) return false;
        if (!input.multiple) {
            input.multiple = true;
            log('multi-select enabled on the sideload picker');
        }
        return true;
    }

    /**
     * The picker is rendered by GM_config.open(), which happens after
     * createGui() resolves, so poll briefly instead of patching once.
     */
    function patchSoon(gui, tries) {
        if (allowMultiple(gui)) return;
        if (tries <= 0) return;
        setTimeout(function () { patchSoon(gui, tries - 1); }, 150);
    }

    function setResult(gui, text) {
        try {
            var fields = gui && gui.gui && gui.gui.fields;
            var field = fields && fields[RESULT_FIELD];
            if (!field) return;
            field.value = text;
            if (typeof field.reload === 'function') field.reload();
        } catch (e) {
            log('could not write the result field:', e);
        }
    }

    /** Build a one-file FileList. Needs DataTransfer (absent on old Safari). */
    function singleFileList(file) {
        if (typeof DataTransfer !== 'function') return null;
        try {
            var transfer = new DataTransfer();
            transfer.items.add(file);
            return transfer.files;
        } catch (e) {
            return null;
        }
    }

    function bytesToBase64(bytes) {
        var chunk = 0x8000;
        var parts = [];
        for (var i = 0; i < bytes.length; i += chunk) {
            parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunk)));
        }
        return btoa(parts.join(''));
    }

    /**
     * Fallback for browsers without DataTransfer: drive the mod loader directly,
     * mirroring what Gui.loadAndAddMod does internally.
     */
    async function addModDirectly(gui, file) {
        var utils = gui.gModUtils;
        var controller = utils && typeof utils.getModLoadController === 'function' ? utils.getModLoadController() : null;
        if (!controller) throw new Error('mod load controller is not available');
        var bytes = new Uint8Array(await file.arrayBuffer());
        var zip = await controller.checkModZipFileIndexDB(bytes);
        if (typeof zip === 'string') throw new Error(zip);
        try {
            await controller.addModIndexDB(zip.name, bytes);
        } catch (error) {
            log('IndexedDB rejected the zip, falling back to localStorage:', error);
            controller.addModLocalStorage(zip.name, bytesToBase64(bytes));
        }
        return zip.name;
    }

    /** Import the selected files one after another, reporting each outcome. */
    function wrapLoadAndAddMod(gui) {
        if (typeof gui.loadAndAddMod !== 'function') return false;
        if (gui.loadAndAddMod.__loadMoreOnce) return true;

        var original = gui.loadAndAddMod;

        var wrapped = async function (input) {
            var files = Array.prototype.slice.call((input && input.files) || []);
            if (files.length <= 1) return original.call(this, input);

            var added = [];
            var failed = [];

            for (var i = 0; i < files.length; i++) {
                var file = files[i];
                try {
                    // Must stay sequential: each addModIndexDB() call rewrites the
                    // whole mod list in IndexedDB.
                    var list = singleFileList(file);
                    if (list) {
                        input.files = list;
                        await original.call(this, input);
                    } else {
                        await addModDirectly(gui, file);
                    }
                    added.push(file.name);
                } catch (error) {
                    failed.push(file.name + ': ' + ((error && error.message) || error));
                }
            }

            input.value = '';
            var summary = 'Success: ' + added.length + '/' + files.length + '. \u5237\u65b0\u9875\u9762\u540e\u751f\u6548';
            if (failed.length) summary += ' | Failed: ' + failed.join('; ');
            // the GUI writes its own message right after this returns, so report later
            setTimeout(function () { setResult(gui, summary); }, 0);
            log('imported ' + added.length + '/' + files.length, failed);

            if (!added.length) throw new Error(failed.join('; '));
            return summary;
        };

        wrapped.__loadMoreOnce = true;
        gui.loadAndAddMod = wrapped;
        log('loadAndAddMod wrapped');
        return true;
    }

    /** Hook GM_config's open() so the picker is patched as soon as it is rendered. */
    function wrapGuiOpen(gui) {
        var config = gui && gui.gui;
        if (!config || typeof config.open !== 'function' || config.open.__loadMoreOnce) return;
        var original = config.open;
        config.open = function () {
            var result = original.apply(this, arguments);
            patchSoon(gui, 6);
            return result;
        };
        config.open.__loadMoreOnce = true;
        log('GM_config.open wrapped');
    }

    /** The manager is rebuilt on every open, so re-apply after each createGui(). */
    function wrapCreateGui(gui) {
        if (typeof gui.createGui !== 'function' || gui.createGui.__loadMoreOnce) return;
        var original = gui.createGui;
        gui.createGui = async function () {
            var result = await original.apply(this, arguments);
            wrapGuiOpen(gui);
            patchSoon(gui, 6);
            return result;
        };
        gui.createGui.__loadMoreOnce = true;
    }

    function install() {
        var gui = guiInstance();
        if (!gui || typeof gui.loadAndAddMod !== 'function') return false;
        wrapLoadAndAddMod(gui);
        wrapCreateGui(gui);
        wrapGuiOpen(gui);
        patchSoon(gui, 4);
        return true;
    }

    var attempts = 0;
    function boot() {
        if (install()) return;
        if (++attempts >= MAX_RETRY) {
            log('ModLoaderGui was not found; giving up after ' + attempts + ' attempts');
            return;
        }
        setTimeout(boot, RETRY_DELAY);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
        boot();
    }
})();
