import { ChevronDown, ChevronUp, FileSpreadsheet, FileText, Table2 } from 'lucide-react'
import { useState } from 'react'

import type { DataTable } from '@/lib/csv-export'
import { exportToCsv } from '@/lib/csv-export'
import { exportToExcel } from '@/lib/excel-export'

import { DropdownItem, DropdownMenu } from './ui/dropdown-menu'

interface DataTableViewProps {
	data: DataTable
	task?: string
}

/**
 * Renders a structured data table with Excel/CSV export capability.
 * Displays in a collapsible card within the ResultCard area.
 */
export function DataTableView({ data, task }: DataTableViewProps) {
	const [expanded, setExpanded] = useState(true)
	const [exporting, setExporting] = useState(false)

	const rowCount = data.rows.length
	const colCount = data.headers.length

	const handleExportCsv = async () => {
		setExporting(true)
		try {
			const filename = task
				? `page-agent-${task.slice(0, 30).replace(/[^a-zA-Z0-9\u4e00-\u9fff]+/g, '-')}.csv`
				: undefined
			exportToCsv(data, filename)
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
			exportToExcel(data, filename)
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
					<span className="text-xs font-medium text-foreground">Data Table</span>
					<span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
						{rowCount} rows x {colCount} cols
					</span>
				</div>

				<div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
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
										className="px-2 py-1.5 text-left font-semibold text-foreground/80 whitespace-nowrap border-b border-blue-500/20"
										title={header}
									>
										<span className="truncate block max-w-[200px]">{header}</span>
									</th>
								))}
								<th className="w-8 px-1 border-b border-blue-500/20" /> {/* Spacer */}
							</tr>
						</thead>
						<tbody>
							{data.rows.map((row, idx) => (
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
									<td className="w-8 px-1" /> {/* Spacer */}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	)
}
