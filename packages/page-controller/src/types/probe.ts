/**
 * Smart Probe - Type definitions for element picking and content extraction
 */

/** User-picked element from page (similar to Chrome DevTools inspector) */
export interface PickedElement {
	/** Element tag name (uppercase, e.g. "DIV", "TABLE") */
	tagName: string
	/** Generated XPath selector for this element */
	xpath: string
	/** Element's bounding rect in viewport */
	rect: { x: number; y: number; width: number; height: number }
	/** Human-readable description: tagName + id/class + text snippet */
	description: string
}

/** Options for content extraction */
export interface ProbeOptions {
	/** Max recursion depth when extracting child content (default: 10) */
	maxDepth?: number
	/** Whether to include hidden elements (default: false) */
	includeHidden?: boolean
	/** Max text length per node in chars (default: 5000) */
	maxTextLength?: number
	/** Output format (default: 'markdown') */
	format?: 'markdown' | 'json' | 'html'
}

/** Metadata about the extracted content */
export interface ProbeMetadata {
	sourceUrl: string
	extractedAt: string
	/** Detected element type category */
	elementType: 'table' | 'list' | 'text' | 'mixed' | 'media' | 'form' | 'code'
	childCount: number
	textLength: number
	hasTables: boolean
	hasLinks: boolean
	hasImages: boolean
}

/** Full probe result */
export interface ProbeResult {
	success: boolean
	xpath: string
	elementDescription: string
	markdown: string
	metadata: ProbeMetadata
}
