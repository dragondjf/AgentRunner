import { Download } from 'lucide-react'
import { useState } from 'react'

import { DropdownItem, DropdownMenu } from '@/components/ui/dropdown-menu'
import type {
	ConversationRecord,
	EnrichedSessionExportData,
	FullSessionExportData,
	SessionExportData,
	SessionExportFormat,
} from '@/lib/session-export'
import {
	EXPORT_FORMATS,
	FULL_DEBUG_EXPORT_FORMATS,
	buildEnrichedExportData,
	buildFullExportData,
	exportSession,
	isExportFormat,
	isFullDebugExportFormat,
} from '@/lib/session-export'

interface SessionExportButtonProps {
	/** Data to export */
	data: SessionExportData
	/** Conversation record (required for full-debug formats) */
	conversation?: ConversationRecord
	/** Optional trigger override (e.g. icon-only for header) */
	trigger?: React.ReactNode
	triggerClassName?: string
	/** Dropdown alignment */
	align?: 'left' | 'right'
}

/**
 * Export button with dropdown menu for session-level exports.
 * Supports: MD / JSON / HTML / PDF / Word / Excel (standard)
 * + Full Debug Report (.md / .json / .xlsx) with complete call records
 */
export function SessionExportButton({
	data,
	conversation,
	trigger,
	triggerClassName,
	align = 'right',
}: SessionExportButtonProps) {
	const [exporting, setExporting] = useState<SessionExportFormat | null>(null)

	async function handleExport(format: SessionExportFormat) {
		if (exporting) return
		setExporting(format)
		try {
			if (isFullDebugExportFormat(format)) {
				// Full-debug formats require async data loading
				if (!conversation) {
					console.warn('[SessionExportButton] Full-debug export needs conversation record')
					return
				}
				const fullData = await buildFullExportData(conversation)
				await exportSession(format, data, fullData)
			} else if (format === 'session-json' && conversation) {
				// JSON export: auto-enrich with full events when conversation is available
				const enrichedData = await buildEnrichedExportData(conversation)
				await exportSession(format, data, enrichedData)
			} else {
				await exportSession(format, data)
			}
		} catch (err) {
			console.error('[SessionExportButton] Export failed:', err)
		} finally {
			setExporting(null)
		}
	}

	return (
		<DropdownMenu
			trigger={
				trigger ?? (
					<>
						<Download className="size-3.5" />
						<span className="hidden sm:inline">导出</span>
					</>
				)
			}
			triggerClassName={`cursor-pointer ${triggerClassName || ''}`}
			align={align}
		>
			{EXPORT_FORMATS.map((opt) => (
				<DropdownItem
					key={opt.format}
					onClick={() => handleExport(opt.format)}
					icon={<span className="text-xs">{opt.icon}</span>}
					disabled={exporting !== null}
				>
					{exporting === opt.format ? '导出中...' : opt.label}
				</DropdownItem>
			))}
			{/* Separator + Full Debug section */}
			{conversation && (
				<>
					<div className="my-1 border-t border-border/50" />
					<div className="px-2 py-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
						Debug
					</div>
					{FULL_DEBUG_EXPORT_FORMATS.map((opt) => (
						<DropdownItem
							key={opt.format}
							onClick={() => handleExport(opt.format)}
							icon={<span className="text-xs">{opt.icon}</span>}
							disabled={exporting !== null}
						>
							{exporting === opt.format ? '导出中...' : opt.label}
						</DropdownItem>
					))}
				</>
			)}
		</DropdownMenu>
	)
}
