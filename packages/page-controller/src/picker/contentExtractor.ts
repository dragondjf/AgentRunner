/**
 * ContentExtractor - Intelligent DOM content → Markdown converter
 *
 * Analyzes element type and extracts structured content as Markdown.
 * Supports: tables, lists, headings, text blocks, images, links,
 * code blocks, forms, and mixed content with recursive descent.
 */
import type { ProbeMetadata, ProbeOptions, ProbeResult } from '../types/probe'
import { generateXPath } from './ElementPicker'

/** Default options */
const DEFAULT_OPTIONS: Required<Omit<ProbeOptions, 'format'>> = {
	maxDepth: 10,
	includeHidden: false,
	maxTextLength: 5000,
}

/**
 * Detect the primary content type category of an element.
 */
export function detectElementType(el: HTMLElement): ProbeMetadata['elementType'] {
	// Table check (direct or nested)
	if (el.tagName === 'TABLE' || el.querySelector('table') !== null) {
		return el.tagName === 'TABLE' ? 'table' : 'mixed'
	}

	// List check
	if (/^(UL|OL|DL)$/i.test(el.tagName)) return 'list'
	if (el.querySelector('ul, ol, dl') !== null) return 'mixed'

	// Code block
	if (/^(PRE|CODE)$/i.test(el.tagName)) return 'code'

	// Form
	if (el.tagName === 'FORM' || el.querySelector('form') !== null) {
		return el.tagName === 'FORM' ? 'form' : 'mixed'
	}

	// Media-heavy
	const imgs = el.querySelectorAll('img').length
	const videos = el.querySelectorAll('video, iframe').length
	const totalChildren = el.querySelectorAll('*').length
	if (totalChildren > 0 && (imgs + videos) / totalChildren > 0.3) return 'media'

	return 'text'
}

/**
 * Build metadata for the extracted result.
 */
export function buildMetadata(
	el: HTMLElement,
	markdown: string,
	elementType: ProbeMetadata['elementType']
): ProbeMetadata {
	return {
		sourceUrl: window.location.href,
		extractedAt: new Date().toISOString(),
		elementType,
		childCount: el.children.length,
		textLength: markdown.length,
		hasTables: el.querySelectorAll('table').length > 0,
		hasLinks: el.querySelectorAll('a[href]').length > 0,
		hasImages: el.querySelectorAll('img').length > 0,
	}
}

/**
 * Truncate text to max length.
 */
function truncate(text: string, maxLen: number): string {
	if (text.length <= maxLen) return text
	return text.slice(0, maxLen) + '...'
}

/**
 * Check if an element is visible (for optional hidden filtering).
 */
function isVisible(el: Element): boolean {
	const htmlEl = el as HTMLElement
	if (!htmlEl.offsetParent && htmlEl.offsetWidth === 0 && htmlEl.offsetHeight === 0) {
		return false
	}
	const style = window.getComputedStyle(htmlEl)
	return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
}

// ─── Main Extraction Engine ──────────────────────────────────────

/**
 * Extract content from a DOM element and format as Markdown.
 * This is the core entry point called by PageController.probeElement().
 */
export function extractContentAsMarkdown(el: HTMLElement, options: ProbeOptions = {}): ProbeResult {
	const opts = { ...DEFAULT_OPTIONS, ...options }
	const xpath = generateXPath(el)
	const description = describeElementSimple(el)

	try {
		const elementType = detectElementType(el)
		const markdown = extractNode(el, 0, opts)
		const metadata = buildMetadata(el, markdown, elementType)

		return {
			success: true,
			xpath,
			elementDescription: description,
			markdown: markdown.trim(),
			metadata,
		}
	} catch (error) {
		return {
			success: false,
			xpath,
			elementDescription: description,
			markdown: '',
			metadata: {
				sourceUrl: window.location.href,
				extractedAt: new Date().toISOString(),
				elementType: 'text',
				childCount: 0,
				textLength: 0,
				hasTables: false,
				hasLinks: false,
				hasImages: false,
			},
		}
	}
}

/**
 * Simple description for error fallback.
 */
function describeElementSimple(el: HTMLElement): string {
	const tag = el.tagName.toLowerCase()
	const idPart = el.id ? `#${el.id}` : ''
	const classPart =
		el.className && typeof el.className === 'string'
			? `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`
			: ''
	return `${tag}${idPart}${classPart}`
}

/**
 * Recursively extract a DOM node into Markdown strings.
 */
function extractNode(
	node: Node,
	depth: number,
	opts: Required<Omit<ProbeOptions, 'format'>>
): string {
	if (depth > opts.maxDepth) return ''

	// Text node
	if (node.nodeType === Node.TEXT_NODE) {
		const text = node.textContent || ''
		// Preserve whitespace in preformatted contexts
		const parent = node.parentElement
		if (parent && /^(PRE|CODE|SCRIPT|STYLE)$/i.test(parent.tagName)) {
			return text
		}
		// Collapse whitespace for normal flow
		return text.replace(/[ \t]+/g, ' ').replace(/(\n){2,}/g, '\n')
	}

	if (!(node instanceof HTMLElement)) return ''

	const el = node

	// Skip hidden elements unless includeHidden is set
	if (!opts.includeHidden && !isVisible(el)) return ''

	// Skip script/style/meta/etc
	if (/^(SCRIPT|STYLE|NOSCRIPT|META|LINK|TEMPLATE|SVG)$/i.test(el.tagName)) return ''

	switch (el.tagName.toUpperCase()) {
		case 'TABLE':
			return extractTable(el, depth, opts)
		case 'UL':
		case 'OL':
			return extractList(el as HTMLOListElement | HTMLUListElement, depth, opts)
		case 'H1':
		case 'H2':
		case 'H3':
		case 'H4':
		case 'H5':
		case 'H6':
			return extractHeading(el as HTMLHeadingElement)
		case 'PRE':
			return extractPre(el)
		case 'IMG':
			return extractImage(el as HTMLImageElement)
		case 'A':
			return extractLink(el as HTMLAnchorElement)
		case 'BR':
			return '\n'
		case 'HR':
			return '\n---\n\n'
		case 'BLOCKQUOTE':
			return extractBlockquote(el, depth, opts)
		case 'DL':
			return extractDefinitionList(el, depth, opts)
		default:
			return extractGenericContainer(el, depth, opts)
	}
}

/**
 * Extract <table> as Markdown table.
 * Reuses logic similar to PageController.extractTable but simpler (no Ant Design merge needed here).
 */
function extractTable(
	table: HTMLTableElement,
	_depth: number,
	opts: Required<Omit<ProbeOptions, 'format'>>
): string {
	const normalizeCell = (cell: HTMLElement): string => {
		let text = ''
		for (const cn of Array.from(cell.childNodes)) {
			if (cn.nodeType === Node.TEXT_NODE) text += cn.textContent ?? ''
			else if (cn.nodeType === Node.ELEMENT_NODE) {
				const cel = cn as HTMLElement
				if (
					/^(input|select|textarea)$/i.test(cel.tagName) &&
					!/^(hidden)$/i.test((cel as HTMLInputElement).type)
				) {
					text += (cel as HTMLInputElement).value || cel.textContent || ''
				} else if (!/^(script|style|button)$/i.test(cel.tagName)) {
					text += cel.textContent ?? ''
				}
			}
		}
		return truncate(
			text
				.replace(/[\r\n\t]+/g, ' ')
				.replace(/\s{2,}/g, ' ')
				.trim(),
			opts.maxTextLength
		)
	}

	// Parse into matrix with colspan/rowspan support
	function parseMatrix(t: HTMLTableElement): string[][] {
		const matrix: (string | null)[][] = []
		const rowSpanCount: number[] = []

		const allRows = t.querySelectorAll(
			':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr'
		)

		for (const tr of allRows) {
			const rowIdx = matrix.length
			matrix[rowIdx] = []
			const row = matrix[rowIdx]
			let colIdx = 0

			while (rowSpanCount[colIdx] > 0) {
				row.push('')
				rowSpanCount[colIdx]--
				colIdx++
			}

			const cells = tr.querySelectorAll('td, th')
			for (const cell of Array.from(cells)) {
				while (rowSpanCount[colIdx] > 0) {
					row.push('')
					rowSpanCount[colIdx]--
					colIdx++
				}

				const text = normalizeCell(cell as HTMLElement)
				const colspan = parseInt(cell.getAttribute('colspan') || '1', 10)
				const rowspan = parseInt(cell.getAttribute('rowspan') || '1', 10)

				for (let c = 0; c < colspan; c++) {
					row[colIdx + c] = c === 0 ? text : ''
				}

				if (rowspan > 1) {
					for (let c = 0; c < colspan; c++) {
						rowSpanCount[colIdx + c] = (rowSpanCount[colIdx + c] || 0) + (rowspan - 1)
					}
				}
				colIdx += colspan
			}
		}

		return matrix.map((r) => r.map((c) => c ?? ''))
	}

	const matrix = parseMatrix(table)
	if (matrix.length === 0) return ''

	// Convert to Markdown table
	const rows: string[] = []
	for (let r = 0; r < matrix.length; r++) {
		const row = matrix[r]
		rows.push('| ' + row.join(' | ') + ' |')
		if (r === 0) {
			rows.push('| ' + row.map(() => '---').join(' | ') + ' |')
		}
	}

	return '\n' + rows.join('\n') + '\n'
}

/**
 * Extract <ul>/<ol> as Markdown list.
 * Handles nested lists recursively.
 */
function extractList(
	list: HTMLUListElement | HTMLOListElement,
	depth: number,
	opts: Required<Omit<ProbeOptions, 'format'>>
): string {
	const tag = list.tagName.toUpperCase()
	const marker = tag === 'OL' ? '%d.' : '-'

	const items: string[] = []
	const lis = list.querySelectorAll(':scope > li')

	for (const li of Array.from(lis)) {
		const itemContent = extractListItem(li, marker, 1, depth + 1, opts)
		items.push(itemContent)
	}

	return '\n' + items.join('\n') + '\n'
}

/**
 * Extract a single <li> with its children (including nested lists).
 */
function extractListItem(
	li: HTMLLIElement,
	parentMarker: string,
	index: number,
	depth: number,
	opts: Required<Omit<ProbeOptions, 'format'>>
): string {
	// Get direct text/content children that aren't sub-lists
	const textParts: string[] = []
	let nestedListMd = ''

	for (const child of Array.from(li.childNodes)) {
		if (child.nodeType === Node.ELEMENT_NODE) {
			const el = child as HTMLElement
			if (/^(UL|OL)$/i.test(el.tagName)) {
				nestedListMd = extractNode(child as HTMLOListElement | HTMLUListElement, depth, opts)
			} else {
				textParts.push(extractNode(el, depth, opts))
			}
		} else if (child.nodeType === Node.TEXT_NODE) {
			textParts.push(extractNode(child, depth, opts))
		}
	}

	const bullet = parentMarker === '%d.' ? `${index}.` : parentMarker === '-' ? '-' : parentMarker
	const text = truncate(textParts.join('').replace(/\n+/g, ' ').trim(), opts.maxTextLength)
	let line = `${bullet} ${text}`

	if (nestedListMd) {
		line = line + '\n' + nestedListMd
	}

	return line
}

/**
 * Extract heading element (h1-h6).
 */
function extractHeading(h: HTMLHeadingElement): string {
	const level = parseInt(h.tagName[1], 10)
	const prefix = '#'.repeat(level)
	const text = h.textContent?.trim() || ''
	return `\n${prefix} ${text}\n`
}

/**
 * Extract <pre> as fenced code block.
 */
function extractPre(pre: HTMLPreElement): string {
	const innerCode = pre.querySelector('code')
	const raw = innerCode ? innerCode.textContent || '' : pre.textContent || ''
	const lang = innerCode?.className?.match(/language-(\w+)/)?.[1] || ''
	return '\n```' + lang + '\n' + raw.trimEnd() + '\n```\n'
}

/**
 * Extract <img> as markdown image syntax.
 */
function extractImage(img: HTMLImageElement): string {
	const alt = img.alt || ''
	const src = img.src || ''
	const title = img.title ? ` "${img.title}"` : ''
	return `![${alt}](${src}${title}) `
}

/**
 * Extract <a> as markdown link syntax.
 */
function extractLink(a: HTMLAnchorElement): string {
	const text = (a.textContent || '').trim()
	const href = a.href || ''
	if (!href) return text
	if (text === href) return `<${href}>`
	return `[${text}](${href})`
}

/**
 * Extract <blockquote>.
 */
function extractBlockquote(
	blockquote: HTMLElement,
	depth: number,
	opts: Required<Omit<ProbeOptions, 'format'>>
): string {
	const inner = extractGenericContainer(blockquote, depth + 1, opts).trim()
	const lines = inner.split('\n')
	const quoted = lines.map((l) => `> ${l}`).join('\n')
	return '\n' + quoted + '\n'
}

/**
 * Extract definition list (<dl>).
 */
function extractDefinitionList(
	dl: HTMLElement,
	depth: number,
	opts: Required<Omit<ProbeOptions, 'format'>>
): string {
	const terms = dl.querySelectorAll(':scope > dt')
	const defs = dl.querySelectorAll(':scope > dd')
	const lines: string[] = []

	for (let i = 0; i < terms.length; i++) {
		const termText = truncate(terms[i].textContent?.trim() || '', opts.maxTextLength)
		lines.push(`**${termText}**`)
		if (defs[i]) {
			const defText = truncate(defs[i].textContent?.trim() || '', opts.maxTextLength)
			lines.push(`: ${defText}`)
		}
	}

	return '\n' + lines.join('\n') + '\n'
}

/**
 * Extract generic container (div, span, p, article, section, etc.)
 * by recursing through children.
 */
function extractGenericContainer(
	el: HTMLElement,
	depth: number,
	opts: Required<Omit<ProbeOptions, 'format'>>
): string {
	const parts: string[] = []

	for (const child of Array.from(el.childNodes)) {
		const extracted = extractNode(child, depth + 1, opts)
		if (extracted) {
			parts.push(extracted)
		}
	}

	let result = parts.join('')

	// Block-level elements get surrounding newlines
	if (
		/^(DIV|P|ARTICLE|SECTION|MAIN|ASIDE|HEADER|FOOTER|NAV|FIGURE|DETAILS|FIELDSET|ADDRESS)$/i.test(
			el.tagName
		)
	) {
		result = '\n' + result.trim() + '\n'
	}

	return result
}
