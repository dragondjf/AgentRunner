/**
 * SingleFile-MV3 integration module for PageAgent Extension.
 *
 * Provides one-click static HTML page export (save entire page as a single .html file).
 *
 * SingleFile is licensed under AGPL-3.0-or-later.
 * Copyright 2010-2020 Gildas Lormeau
 * https://github.com/gildas-lormeau/SingleFile-MV3
 *
 * @module singlefile
 */
export {
	savePageAsHTML,
	cancelActiveSave,
	getSaveStatus,
	initSingleFileListener,
	onTabRemoved,
} from './background'
export { initSingleFileBridge } from './bridge'
export { injectSingleFileScripts, isSingleFileInjected, cancelSaveOperation } from './injector'
export {
	DEFAULT_SAVE_OPTIONS,
	type SingleFileStatus,
	type SingleFileResult,
	type SingleFileProgress,
	type SingleFileSaveOptions,
} from './types'
