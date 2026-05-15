/**
 * Data Parser - Extracts structured tabular data from Agent's done result text.
 *
 * Supports:
 *  1. JSON array:   [{ "col1": "val1", ... }, ...]
 *  2. Markdown table: | Header1 | Header2 | \n | val1    | val2    |
 *  3. CSV-like text with header row
 */
import type { DataTable } from './csv-export'

/**
 * Result of parsing attempt
 */
export interface ParseResult {
	success: boolean
	data?: DataTable
	reason?: string
}

/** Minimum rows to consider as valid table data */
const MIN_ROWS = 1

/** Minimum columns to consider valid */
const MIN_COLS = 2

/**
 * Try to parse structured data from agent's done result text.
 * Attempts multiple strategies and returns the first successful parse.
 *
 * @param text - The done action's result text (input.text or output)
 * @returns ParseResult with parsed DataTable or failure reason
 */
export function parseAgentResult(text: string): ParseResult {
	if (!text || !text.trim()) {
		return { success: false, reason: 'Empty text' }
	}

	const trimmed = text.trim()

	// Strategy 1: JSON array
	const jsonResult = tryParseJsonArray(trimmed)
	if (jsonResult.success) return jsonResult

	// Strategy 2: Markdown table
	const mdResult = tryParseMarkdownTable(trimmed)
	if (mdResult.success) return mdResult

	// Strategy 3: CSV-like format
	const csvResult = tryParseCsvLike(trimmed)
	if (csvResult.success) return csvResult

	return { success: false, reason: 'No structured data detected' }
}

// ─── Strategy 1: JSON Array ────────────────────────────────────

function tryParseJsonArray(text: string): ParseResult {
	// Try to find a JSON array in the text (might be wrapped in code fences or other text)
	const jsonMatch = /(?:```(?:json)?\s*\n?)?(\[[\s\S]*?\])(?:\n?```)?/.exec(text)
	if (!jsonMatch) return { success: false }

	try {
		const arr = JSON.parse(jsonMatch[1])
		if (!Array.isArray(arr) || arr.length < MIN_ROWS) {
			return { success: false, reason: 'JSON is not an array or too few rows' }
		}

		// Normalize each item to a flat string record
		const rows: Record<string, string>[] = []
		const headersSet = new Set<string>()

		for (const item of arr) {
			if (typeof item !== 'object' || item === null) continue
			const flatRow: Record<string, string> = {}
			for (const [key, value] of Object.entries(item)) {
				const strValue = normalizeCellValue(value)
				flatRow[key] = strValue
				headersSet.add(key)
			}
			if (Object.keys(flatRow).length >= MIN_COLS) {
				rows.push(flatRow)
			}
		}

		if (rows.length < MIN_ROWS || headersSet.size < MIN_COLS) {
			return { success: false, reason: 'Parsed data too sparse' }
		}

		// Preserve insertion order for headers
		const headers = extractOrderedHeaders(arr, headersSet)

		return {
			success: true,
			data: { headers, rows },
		}
	} catch {
		return { success: false, reason: 'Invalid JSON' }
	}
}

/** Extract headers preserving order from first few objects */
function extractOrderedHeaders(arr: unknown[], headersSet: Set<string>): string[] {
	const seen = new Set<string>()
	const ordered: string[] = []
	for (const item of arr.slice(0, 5)) {
		if (typeof item !== 'object' || item === null) continue
		for (const key of Object.keys(item)) {
			if (headersSet.has(key) && !seen.has(key)) {
				seen.add(key)
				ordered.push(key)
			}
		}
	}
	// Add any remaining headers not in first 5 objects
	for (const h of headersSet) {
		if (!seen.has(h)) ordered.push(h)
	}
	return ordered
}

/** Convert any value to string for CSV */
function normalizeCellValue(value: unknown): string {
	if (value === null || value === undefined) return ''
	if (typeof value === 'string') return value
	if (typeof value === 'number' || typeof value === 'boolean') return String(value)
	if (Array.isArray(value)) return value.map(normalizeCellValue).join('; ')
	if (typeof value === 'object') return JSON.stringify(value ?? {})
	// eslint-disable-next-line @typescript-eslint/no-base-to-string -- all primitive types handled above
	return String(value)
}

// ─── Strategy 2: Markdown Table ────────────────────────────────

function tryParseMarkdownTable(text: string): ParseResult {
	// Find markdown table blocks
	const tableRegex = /^\|.+\|[\r\n]+\|[-:\s|]+\|[\r\n]+((?:\|.+\|[\r\n]*)+)/gm
	let match: RegExpExecArray | null

	while ((match = tableRegex.exec(text)) !== null) {
		const result = parseMarkdownTableBlock(match[0])
		if (result.success) return result
	}

	return { success: false, reason: 'No markdown table found' }
}

export function parseMarkdownTableBlock(block: string): ParseResult {
	const lines = block
		.trim()
		.split('\n')
		.filter((l) => l.trim().startsWith('|'))
	if (lines.length < 2) return { success: false }

	// Parse header line
	const headers = parseMdRow(lines[0])
	if (headers.length < MIN_COLS) return { success: false }

	// Skip separator line (line index 1)
	const rows: Record<string, string>[] = []
	for (let i = 2; i < lines.length; i++) {
		const cells = parseMdRow(lines[i])
		const row: Record<string, string> = {}
		headers.forEach((h, idx) => {
			row[h] = cells[idx] ?? ''
		})
		rows.push(row)
	}

	if (rows.length < MIN_ROWS) return { success: false }

	return { success: true, data: { headers, rows: deduplicateHeaderRow(headers, rows) } }
}

function parseMdRow(line: string): string[] {
	return line
		.split('|')
		.map((c) => c.trim())
		.filter((_, i, arr) => i > 0 && i < arr.length - 1) // Remove empty before first | and after last |
}

// ─── Strategy 3: CSV-like text ─────────────────────────────────

function tryParseCsvLike(text: string): ParseResult {
	const lines = text
		.trim()
		.split('\n')
		.filter((l) => l.trim())
	if (lines.length < 2) return { success: false }

	// Try parsing first line as comma-separated headers
	const headers = parseCsvLine(lines[0])
	if (headers.length < MIN_COLS) return { success: false }

	const rows: Record<string, string>[] = []
	for (let i = 1; i < lines.length; i++) {
		const cells = parseCsvLine(lines[i])
		const row: Record<string, string> = {}
		headers.forEach((h, idx) => {
			row[h] = cells[idx] ?? ''
		})
		rows.push(row)
	}

	if (rows.length < MIN_ROWS) return { success: false }

	return { success: true, data: { headers, rows: deduplicateHeaderRow(headers, rows) } }
}

function parseCsvLine(line: string): string[] {
	const cells: string[] = []
	let current = ''
	let inQuotes = false

	for (let i = 0; i < line.length; i++) {
		const ch = line[i]
		if (inQuotes) {
			if (ch === '"') {
				// Check for escaped quote
				if (i + 1 < line.length && line[i + 1] === '"') {
					current += '"'
					i++ // skip next quote
				} else {
					inQuotes = false
				}
			} else {
				current += ch
			}
		} else {
			if (ch === '"') {
				inQuotes = true
			} else if (ch === ',') {
				cells.push(current.trim())
				current = ''
			} else {
				current += ch
			}
		}
	}
	cells.push(current.trim())

	return cells
}

// ─── Header Row Deduplication ──────────────────────────────────

/**
 * Remove the first data row if it exactly matches the header values.
 *
 * Some extracted markdown tables (especially from pages without proper `---` separators)
 * produce a duplicate header row that gets parsed as data by the CSV fallback strategy.
 * This function detects and removes such duplicates.
 */
function deduplicateHeaderRow(
	headers: string[],
	rows: Record<string, string>[]
): Record<string, string>[] {
	if (rows.length === 0) return rows

	const first = rows[0]
	const isDuplicate = headers.every(
		(h) => (first[h] ?? '').trim().toLowerCase() === h.trim().toLowerCase()
	)

	return isDuplicate ? rows.slice(1) : rows
}

// ─── Multi-Table Support ───────────────────────────────────────

/**
 * Parse ALL markdown table blocks from text (not just the first one).
 * Used by md-renderer splitContent for consistent multi-table rendering.
 *
 * @returns Array of parsed tables in document order
 */
export function parseAllMarkdownTables(text: string): ParseResult[] {
	const results: ParseResult[] = []
	const tableRegex = /^\|.+\|[\r\n]+\|[-:\s|]+\|[\r\n]+((?:\|.+\|[\r\n]*)+)/gm
	let match: RegExpExecArray | null

	while ((match = tableRegex.exec(text)) !== null) {
		const result = parseMarkdownTableBlock(match[0])
		if (result.success && result.data) {
			results.push(result)
		}
	}

	return results
}

/**
 * Enhanced parseAgentResult that returns all found tables.
 * Falls back to single-table behavior for backward compat.
 */
export function parseAgentResultAll(text: string): {
	success: boolean
	data?: DataTable[]
	reason?: string
} {
	if (!text || !text.trim()) return { success: false, reason: 'Empty text' }

	// Strategy 1: Multiple JSON arrays
	const jsonMatches = /(?:```(?:json)?\s*\n?)?(\[[\s\S]*?\])(?:\n?```)?/g
	let jsonMatch: RegExpExecArray | null
	const allData: DataTable[] = []
	while ((jsonMatch = jsonMatches.exec(text)) !== null) {
		try {
			const arr = JSON.parse(jsonMatch[1])
			if (Array.isArray(arr) && arr.length >= MIN_ROWS) {
				const result = tryParseJsonArray(
					text.slice(jsonMatch.index, jsonMatch.index + jsonMatch[0].length)
				)
				if (result.success && result.data) allData.push(result.data)
			}
		} catch {
			/* skip */
		}
	}
	if (allData.length > 0) return { success: true, data: allData }

	// Strategy 2: All markdown tables
	const mdTables = parseAllMarkdownTables(text)
	if (mdTables.length > 0) {
		return { success: true, data: mdTables.map((t) => t.data!).filter(Boolean) }
	}

	// Strategy 3: CSV fallback
	const csvResult = tryParseCsvLike(text.trim())
	if (csvResult.success && csvResult.data) {
		return { success: true, data: [csvResult.data] }
	}

	return { success: false, reason: 'No structured data detected' }
}
