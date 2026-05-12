/**
 * Excel (.xlsx) Export utilities for AgentRunner
 * Uses SheetJS (xlsx) to generate real Excel workbooks with formatting
 */
import * as XLSX from 'xlsx'

import type { DataTable } from './csv-export'

/**
 * Build a worksheet from DataTable with auto column widths
 */
function buildWorksheet(data: DataTable): XLSX.WorkSheet {
	// Build 2D array: [headers, ...rows]
	const aoa: unknown[][] = [data.headers]
	for (const row of data.rows) {
		aoa.push(data.headers.map((h) => row[h] ?? ''))
	}

	const ws = XLSX.utils.aoa_to_sheet(aoa)

	// Auto-detect column widths based on content
	const colWidths: { wch?: number }[] = []
	for (const [c, header] of data.headers.entries()) {
		let maxLen = (header ?? '').length
		for (const row of data.rows) {
			const val = row[header] ?? ''
			maxLen = Math.max(maxLen, val.length)
		}
		colWidths.push({ wch: Math.min(Math.max(maxLen + 2, 10), 60) })
	}
	ws['!cols'] = colWidths

	// Add auto filter to header row
	ws['!autofilter'] = {
		ref: `A1:${XLSX.utils.encode_col(data.headers.length - 1)}${data.rows.length + 1}`,
	}

	return ws
}

/**
 * Generate a filename with timestamp if not provided
 */
function resolveFilename(filename?: string): string {
	if (filename) return filename.replace(/\.csv$/i, '.xlsx')
	return `page-agent-data-${formatTimestamp(Date.now())}.xlsx`
}

/**
 * Format timestamp for filename: YYYY-MM-DD_HH-MM-SS
 */
function formatTimestamp(ts: number): string {
	const d = new Date(ts)
	const pad = (n: number) => n.toString().padStart(2, '0')
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}`
}

/**
 * Export a DataTable to .xlsx file and trigger browser download
 *
 * Features:
 * - Auto column widths
 * - Auto-filter on header row
 * - Proper Chinese character encoding (native XLSX binary)
 */
export function exportToExcel(data: DataTable, filename?: string): void {
	const ws = buildWorksheet(data)
	const wb = XLSX.utils.book_new()
	XLSX.utils.book_append_sheet(wb, ws, 'Data')

	const xlsxFilename = resolveFilename(filename)
	XLSX.writeFile(wb, xlsxFilename, { bookType: 'xlsx' })
}
