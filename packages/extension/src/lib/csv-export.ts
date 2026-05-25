/**
 * CSV Export utilities for AgentRunner
 * Generates CSV files from structured data tables with proper UTF-8 BOM for Excel compatibility
 */

export interface DataTable {
	headers: string[]
	rows: Record<string, string>[]
}

/**
 * Escape a CSV cell value - handles commas, quotes, and newlines
 */
function escapeCsvCell(value: string): string {
	if (value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r')) {
		return `"${value.replace(/"/g, '""')}"`
	}
	return value
}

/**
 * Generate CSV string from a DataTable
 */
export function generateCsvContent(data: DataTable): string {
	const headerLine = data.headers.map(escapeCsvCell).join(',')
	const dataLines = data.rows.map((row) =>
		data.headers.map((h) => escapeCsvCell(row[h] ?? '')).join(',')
	)
	return [headerLine, ...dataLines].join('\n')
}

/**
 * Trigger browser download of a CSV file
 * Uses UTF-8 BOM to ensure Excel correctly displays Chinese characters
 */
export function downloadCsv(csvContent: string, filename: string): void {
	const bom = '\uFEFF'
	const blob = new Blob([bom + csvContent], { type: 'text/csv;charset=utf-8' })
	const url = URL.createObjectURL(blob)
	const link = document.createElement('a')
	link.href = url
	link.download = filename
	document.body.appendChild(link) // Required for Firefox
	link.click()
	document.body.removeChild(link)
	URL.revokeObjectURL(url)
}

/**
 * Export a DataTable to CSV file download
 */
export function exportToCsv(data: DataTable, filename?: string): void {
	const csv = generateCsvContent(data)
	const safeFilename = filename ?? `page-agent-data-${formatTimestamp(Date.now())}.csv`
	downloadCsv(csv, safeFilename)
}

/**
 * Copy DataTable as CSV to system clipboard
 * Uses UTF-8 BOM for Excel compatibility
 */
export async function copyCsvToClipboard(data: DataTable): Promise<void> {
	const csv = generateCsvContent(data)
	const bom = '\uFEFF'
	await navigator.clipboard.writeText(bom + csv)
}

/**
 * Format timestamp for filename: YYYY-MM-DD_HH-MM-SS
 */
function formatTimestamp(ts: number): string {
	const d = new Date(ts)
	const pad = (n: number) => n.toString().padStart(2, '0')
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`
}
