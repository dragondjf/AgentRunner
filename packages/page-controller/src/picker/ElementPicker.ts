/**
 * ElementPicker - Chrome DevTools-style element inspector
 *
 * Allows users to hover over and click any DOM element to select it.
 * Provides visual highlight overlay similar to DevTools inspect mode.
 */
import type { PickedElement } from '../types/probe'

// CSS class name constants
const OVERLAY_ID = 'page-agent-picker-overlay'
const LABEL_ID = 'page-agent-picker-label'

/**
 * Generate a short description of an element for display.
 * Format: TAGNAME#id.class (text snippet)
 */
function describeElement(el: HTMLElement): string {
	const tag = el.tagName.toLowerCase()
	const parts: string[] = [tag]

	if (el.id) parts.push(`#${el.id}`)
	if (el.className && typeof el.className === 'string') {
		const classes = el.className.trim().split(/\s+/).slice(0, 3).join('.')
		if (classes) parts.push(`.${classes}`)
	}

	// Add text snippet (max 40 chars)
	const text = el.textContent?.trim() || ''
	if (text) {
		parts.push(` — ${text.slice(0, 40)}${text.length > 40 ? '...' : ''}`)
	}

	return parts.join('')
}

/**
 * Check if an element should be excluded from picker selection.
 * Exclude page-agent's own UI elements.
 */
function isExcluded(el: Element | null): boolean {
	if (!el || !(el instanceof HTMLElement)) return true

	// Exclude our own overlay/label elements
	if (el.id === OVERLAY_ID || el.id === LABEL_ID) return true
	if (el.closest(`#${OVERLAY_ID}`) || el.closest(`#${LABEL_ID}`)) return true

	// Exclude page-agent injected elements
	if (el.hasAttribute('data-page-agent-ignore') || el.hasAttribute('data-browser-use-ignore'))
		return true

	return false
}

/**
 * Generate XPath for an element using positional indexing.
 * Similar to getXPathTree from dom_tree but standalone version.
 */
export function generateXPath(element: HTMLElement): string {
	const segments: string[] = []
	let current: Element | null = element

	while (current && current.nodeType === Node.ELEMENT_NODE) {
		const tagName = current.tagName.toLowerCase()

		// Find position among same-tag siblings
		const parent = current.parentElement
		let position = 0

		if (parent) {
			for (const sibling of Array.from(parent.children)) {
				if (sibling.tagName === current.tagName) position++
				if (sibling === current) break
			}
		}

		const indexStr = position > 1 ? `[${position}]` : ''
		segments.unshift(`${tagName}${indexStr}`)

		current = current.parentElement
	}

	return segments.join('/')
}

export class ElementPicker {
	private active = false
	private overlay: HTMLDivElement | null = null
	private label: HTMLDivElement | null = null
	private currentEl: HTMLElement | null = null
	private resolvePromise: ((value: PickedElement) => void) | null = null
	private rejectPromise: ((reason: Error) => void) | null = null

	// Event handlers (bound once, stable references)
	private readonly onMouseMove = (e: MouseEvent) => {
		if (!this.active) return

		// Use elementFromPoint at mouse position
		const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null
		if (!el || isExcluded(el)) return

		// Skip if it's the same element (avoid re-rendering)
		if (this.currentEl && this.currentEl.isSameNode(el)) return

		this.currentEl = el
		this.highlightElement(el)
	}

	private readonly onClick = (e: MouseEvent) => {
		if (!this.active || !this.currentEl) return

		e.preventDefault()
		e.stopPropagation()
		e.stopImmediatePropagation()

		const el = this.currentEl
		this.stop()
		this.resolveWithElement(el)
	}

	private readonly onKeyDown = (e: KeyboardEvent) => {
		if (!this.active) return

		if (e.key === 'Escape') {
			e.preventDefault()
			e.stopPropagation()
			this.stop()
			this.rejectPromise?.(new Error('User cancelled (ESC)'))
		}
	}

	/**
	 * Create the highlight overlay and info label elements.
	 */
	private ensureOverlay(): void {
		if (this.overlay) return // already created

		// Highlight overlay
		this.overlay = document.createElement('div')
		this.overlay.id = OVERLAY_ID
		Object.assign(this.overlay.style, {
			position: 'fixed',
			pointerEvents: 'none',
			zIndex: '2147483647',
			border: '2px solid #3b82f6',
			backgroundColor: 'rgba(59, 130, 246, 0.10)',
			transition: 'all 0.08s ease',
			borderRadius: '2px',
			display: 'none',
		})

		// Info label
		this.label = document.createElement('div')
		this.label.id = LABEL_ID
		Object.assign(this.label.style, {
			position: 'fixed',
			zIndex: '2147483647',
			background: '#1e293b',
			color: '#f8fafc',
			padding: '2px 8px',
			borderRadius: '4px',
			fontSize: '11px',
			fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, monospace',
			pointerEvents: 'none',
			whiteSpace: 'nowrap',
			maxWidth: '400px',
			overflow: 'hidden',
			textOverflow: 'ellipsis',
			display: 'none',
			boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
		})

		document.body.appendChild(this.overlay)
		document.body.appendChild(this.label)
	}

	/**
	 * Update overlay position and size to highlight the given element.
	 */
	private highlightElement(el: HTMLElement): void {
		if (!this.overlay || !this.label) return

		const rect = el.getBoundingClientRect()

		// Position overlay on element
		Object.assign(this.overlay.style, {
			display: 'block',
			left: `${rect.left}px`,
			top: `${rect.top}px`,
			width: `${rect.width}px`,
			height: `${rect.height}px`,
		})

		// Show label above the highlighted element
		const desc = describeElement(el)
		this.label.textContent = desc
		const labelTop = rect.top > 24 ? `${rect.top - 22}px` : `${rect.bottom + 4}px`
		const labelLeft = Math.min(rect.left, window.innerWidth - 420)

		Object.assign(this.label.style, {
			display: 'block',
			left: `${Math.max(0, labelLeft)}px`,
			top: labelTop,
		})
	}

	/**
	 * Resolve the pick Promise with the selected element data.
	 */
	private resolveWithElement(el: HTMLElement): void {
		const rect = el.getBoundingClientRect()
		const result: PickedElement = {
			tagName: el.tagName,
			xpath: generateXPath(el),
			rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
			description: describeElement(el),
		}
		this.resolvePromise?.(result)
		this.resolvePromise = null
		this.rejectPromise = null
	}

	/**
	 * Enter element picking mode.
	 * Returns a Promise that resolves when user clicks an element,
	 * or rejects if cancelled (ESC).
	 */
	pick(): Promise<PickedElement> {
		if (this.active) {
			return Promise.reject(new Error('Picker is already active'))
		}

		this.active = true
		this.ensureOverlay()
		this.currentEl = null

		return new Promise<PickedElement>((resolve, reject) => {
			this.resolvePromise = resolve
			this.rejectPromise = reject

			// Use capture phase + passive:false for full control
			document.addEventListener('mousemove', this.onMouseMove, { capture: true, passive: true })
			document.addEventListener('click', this.onClick, { capture: true })
			document.addEventListener('keydown', this.onKeyDown, { capture: true })

			// Change cursor to crosshair
			document.documentElement.style.cursor = 'crosshair'
		})
	}

	/**
	 * Exit picking mode and clean up event listeners / overlay.
	 */
	stop(): void {
		if (!this.active) return

		this.active = false

		// Remove event listeners
		document.removeEventListener('mousemove', this.onMouseMove, { capture: true })
		document.removeEventListener('click', this.onClick, { capture: true })
		document.removeEventListener('keydown', this.onKeyDown, { capture: true })

		// Remove overlay elements
		this.overlay?.remove()
		this.label?.remove()
		this.overlay = null
		this.label = null
		this.currentEl = null

		// Restore cursor
		document.documentElement.style.cursor = ''
	}

	/** Check if picker is currently active */
	get isActive(): boolean {
		return this.active
	}
}
