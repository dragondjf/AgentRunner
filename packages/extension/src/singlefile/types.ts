/**
 * SingleFile-MV3 integration types for PageAgent Extension.
 *
 * SingleFile is licensed under AGPL-3.0-or-later.
 * Copyright 2010-2020 Gildas Lormeau
 * https://github.com/gildas-lormeau/SingleFile-MV3
 */

/** Status of a SingleFile save operation */
export type SingleFileStatus =
	| 'idle'
	| 'injecting'
	| 'saving'
	| 'downloading'
	| 'complete'
	| 'error'
	| 'cancelled'

/** Result returned after a successful save */
export interface SingleFileResult {
	success: boolean
	filename?: string
	error?: string
}

/** Progress event during save */
export interface SingleFileProgress {
	stage: 'injecting' | 'saving' | 'downloading'
	message?: string
}

/** Options passed to SingleFile content.save */
export interface SingleFileSaveOptions {
	/** Remove hidden elements from the saved page */
	removeHiddenElements?: boolean
	/** Remove unused CSS styles */
	removeUnusedStyles?: boolean
	/** Remove unused fonts */
	removeUnusedFonts?: boolean
	/** Compress HTML output */
	compressHTML?: boolean
	/** Compress CSS output */
	compressCSS?: boolean
	/** Load deferred images before saving */
	loadDeferredImages?: boolean
	/** Max idle time (ms) for loading deferred images */
	loadDeferredImagesMaxIdleTime?: number
	/** Resolve links to absolute URLs */
	resolveLinks?: boolean
	/** Remove frames content */
	removeFrames?: boolean
	/** Include favicon */
	saveFavicon?: boolean
	/** Block scripts during save */
	blockScripts?: boolean
	/** Block videos during save */
	blockVideos?: boolean
	/** Block audios during save */
	blockAudios?: boolean
	/** Filename template (e.g. "{page-title} ({date-locale} {time-locale}).html") */
	filenameTemplate?: string
	/** Maximum filename length */
	filenameMaxLength?: number
	/** Replace character for invalid filename chars */
	filenameReplacementCharacter?: string
	/** Attempt to save raw page */
	saveRawPage?: boolean
	/** Add SingleFile infobar */
	includeInfobar?: boolean
	/** Include BOM in output */
	includeBOM?: boolean
	/** Delay before processing (ms) */
	delayBeforeProcessing?: number
}

/** Default save options */
export const DEFAULT_SAVE_OPTIONS: SingleFileSaveOptions = {
	removeHiddenElements: true,
	removeUnusedStyles: true,
	removeUnusedFonts: true,
	compressHTML: true,
	compressCSS: false,
	loadDeferredImages: true,
	loadDeferredImagesMaxIdleTime: 1500,
	resolveLinks: true,
	removeFrames: false,
	saveFavicon: true,
	blockScripts: true,
	blockVideos: true,
	blockAudios: true,
	includeInfobar: false,
	includeBOM: false,
	saveRawPage: false,
	delayBeforeProcessing: 0,
	filenameMaxLength: 192,
	filenameReplacementCharacter: '_',
}

/** File references for script injection — paths relative to public/singlefile/ */
export const SINGLEFILE_SCRIPTS = {
	/** Injected in all frames first (ISOLATED world) */
	FRAME_SCRIPTS: [
		'singlefile/chrome-browser-polyfill.js',
		'singlefile/single-file-frames.js',
		'singlefile/single-file-extension-frames.js',
	],
	/** Injected in main frame (ISOLATED world) */
	BOOTSTRAP_SCRIPTS: [
		'singlefile/chrome-browser-polyfill.js',
		'singlefile/single-file-bootstrap.js',
		'singlefile/single-file-extension-bootstrap.js',
		'singlefile/single-file-infobar.js',
	],
	/** Injected in all frames (MAIN world) for hooks */
	HOOK_SCRIPTS: ['singlefile/single-file-hooks-frames.js'],
	/** Injected after bootstrap to activate SingleFile in main frame */
	CONTENT_SCRIPTS: ['singlefile/single-file.js', 'singlefile/single-file-extension.js'],
} as const

// ── Message format ──
// SingleFile internal messages use { method: "content.save", options: {...} }
// PageAgent uses { type: "SINGLEFILE_SAVE" } prefix to avoid collision
export const SINGLEFILE_MSG_PREFIX = 'SINGLEFILE_'
