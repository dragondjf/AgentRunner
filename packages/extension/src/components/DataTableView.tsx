import {
	ArrowUpDown,
	BarChart3,
	ChevronDown,
	ChevronUp,
	ClipboardCopy,
	FileSpreadsheet,
	FileText,
	Table2,
} from 'lucide-react'
import { useMemo, useState } from 'react'

import type { DataTable } from '@/lib/csv-export'
import { copyCsvToClipboard, exportToCsv, generateCsvContent } from '@/lib/csv-export'
import { exportToExcel } from '@/lib/excel-export'

import { DropdownItem, DropdownMenu } from './ui/dropdown-menu'

interface DataTableViewProps {
	data: DataTable
	task?: string
}

interface SortState {
	columnKey: string | null
	direction: 'asc' | 'desc'
}

/**
 * Renders a structured data table with sort, Excel/CSV export capability.
 * Displays in a collapsible card within the ResultCard area.
 */
export function DataTableView({ data, task }: DataTableViewProps) {
	const [expanded, setExpanded] = useState(true)
	const [exporting, setExporting] = useState(false)
	const [sort, setSort] = useState<SortState>({ columnKey: null, direction: 'asc' })

	const rowCount = data.rows.length
	const colCount = data.headers.length

	// Memoized sorted rows (numeric + locale-aware)
	const sortedRows = useMemo(() => {
		if (!sort.columnKey) return data.rows
		return [...data.rows].sort((a, b) => {
			const aVal = a[sort.columnKey!] ?? ''
			const bVal = b[sort.columnKey!] ?? ''

			// Try numeric comparison first (strip non-numeric chars)
			const aNum = parseFloat(aVal.replace(/[^-0-9.]/g, ''))
			const bNum = parseFloat(bVal.replace(/[^-0-9.]/g, ''))
			if (!isNaN(aNum) && !isNaN(bNum)) {
				return sort.direction === 'asc' ? aNum - bNum : bNum - aNum
			}
			// Fallback to string comparison (Chinese-aware)
			const cmp = aVal.localeCompare(bVal, 'zh-CN', { numeric: true })
			return sort.direction === 'asc' ? cmp : -cmp
		})
	}, [data.rows, sort])

	const handleSort = (header: string) => {
		setSort((prev) => ({
			columnKey: header,
			direction: prev.columnKey === header && prev.direction === 'asc' ? 'desc' : 'asc',
		}))
	}

	const handleExportCsv = async () => {
		setExporting(true)
		try {
			const filename = task
				? `page-agent-${task.slice(0, 30).replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, '-')}.csv`
				: undefined
			exportToCsv(data, filename) // Always exports original unsorted data
		} finally {
			setExporting(false)
		}
	}

	const handleExportExcel = async () => {
		setExporting(true)
		try {
			const filename = task
				? `page-agent-${task.slice(0, 30).replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, '-')}.xlsx`
				: undefined
			exportToExcel(data, filename) // Always exports original unsorted data
		} finally {
			setExporting(false)
		}
	}

	const handleCopyCsv = async () => {
		setExporting(true)
		try {
			await copyCsvToClipboard(data)
		} finally {
			setExporting(false)
		}
	}

	const handleAutoChart = async () => {
		setExporting(true)
		try {
			const csv = generateCsvContent(data)
			// Dual insurance: clipboard + chrome.storage.session
			const bom = '\uFEFF'
			await navigator.clipboard.writeText(bom + csv)

			if (typeof chrome !== 'undefined' && chrome.storage?.session) {
				await chrome.storage.session.set({ chart_auto_data: csv })
				await chrome.tabs.create({
					url: chrome.runtime.getURL('chartmaker/index.html#auto-chart'),
				})
			}
		} finally {
			setExporting(false)
		}
	}

	return (
		<div className="mt-3 rounded-lg border border-blue-500/30 bg-blue-500/5 overflow-hidden">
			{/* Header bar */}
			<div
				className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-blue-500/10 transition-colors"
				onClick={() => setExpanded(!expanded)}
			>
				<div className="flex items-center gap-2">
					<Table2 className="size-4 text-blue-500" />
					<span className="text-xs font-medium text-foreground">数据表</span>
					<span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
						{rowCount} 行 x {colCount} 列
					</span>
					{sort.columnKey && (
						<span className="text-[9px] text-blue-400 bg-blue-500/10 px-1.5 py-0.5 rounded flex items-center gap-1">
							按 "{sort.columnKey}" {sort.direction === 'asc' ? '↑' : '↓'}
							<button
								type="button"
								className="ml-0.5 hover:text-red-400 leading-none"
								onClick={(e) => {
									e.stopPropagation()
									setSort({ columnKey: null, direction: 'asc' })
								}}
							>
								✕
							</button>
						</span>
					)}
				</div>

				<div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
					<button
						type="button"
						className="flex items-center gap-1 text-[10px] text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 border border-blue-500/30 rounded px-2 py-1 transition-colors cursor-pointer disabled:opacity-50"
						disabled={exporting}
						title="一键图表分析：自动将数据导入图表制作专家并生成可视化图表"
						onClick={handleAutoChart}
					>
						<BarChart3 className="size-3" />
						一键图表分析
					</button>

					<DropdownMenu
						trigger={
							<>
								<span className="text-[10px]">导出</span>
								<ChevronDown className="size-3" />
							</>
						}
						triggerClassName="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground border border-border/40 rounded px-2 py-1 transition-colors"
					>
						<DropdownItem
							onClick={handleExportCsv}
							icon={<FileText className="size-3" />}
							disabled={exporting}
						>
							导出 CSV
						</DropdownItem>
						<DropdownItem
							onClick={handleExportExcel}
							icon={<FileSpreadsheet className="size-3" />}
							disabled={exporting}
						>
							导出 Excel
						</DropdownItem>
						<DropdownItem
							onClick={handleCopyCsv}
							icon={<ClipboardCopy className="size-3" />}
							disabled={exporting}
						>
							复制到剪切板
						</DropdownItem>
					</DropdownMenu>

					<button
						type="button"
						className="p-0.5 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
					>
						{expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
					</button>
				</div>
			</div>

			{/* Table body */}
			{expanded && (
				<div className="overflow-x-auto max-h-[400px] overflow-y-auto border-t border-blue-500/20">
					<table className="w-full text-[11px]">
						<thead className="sticky top-0 bg-blue-500/10 z-1">
							<tr>
								{data.headers.map((header) => (
									<th
										key={header}
										className="px-2 py-1.5 text-left font-semibold text-foreground/80 whitespace-nowrap border-b border-blue-500/20 cursor-pointer hover:bg-blue-500/15 transition-colors select-none"
										title={`点击排序: ${header}`}
										onClick={(e) => {
											e.stopPropagation()
											handleSort(header)
										}}
									>
										<span className="truncate block max-w-[200px] inline-flex items-center gap-1">
											{header}
											<ArrowUpDown
												className={`size-3 opacity-40 hover:opacity-100 ${sort.columnKey === header ? '!opacity-100 text-blue-400' : ''}`}
											/>
										</span>
									</th>
								))}
								<th className="w-8 px-1 border-b border-blue-500/20" />
							</tr>
						</thead>
						<tbody>
							{sortedRows.map((row, idx) => (
								<tr key={idx} className={idx % 2 === 0 ? 'bg-transparent' : 'bg-muted/30'}>
									{data.headers.map((header) => (
										<td
											key={header}
											className="px-2 py-1.5 text-foreground/70 max-w-[250px] align-top"
										>
											<span className="block truncate" title={row[header] ?? ''}>
												{row[header] ?? ''}
											</span>
										</td>
									))}
									<td className="w-8 px-1" />
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	)
}
