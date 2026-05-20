/**
 * QuickExtractButton — Pure trigger for one-click table extraction.
 * Delegates result rendering to parent via onExtract/onError callbacks.
 */
import { Loader2, Table2 } from 'lucide-react'
import { useState } from 'react'

import { cn } from '@/lib/utils'

import { RemotePageController } from '../agent/RemotePageController'
import { TabsController } from '../agent/TabsController'

interface QuickExtractButtonProps {
	disabled?: boolean
	/** Called when extraction starts (for parent loading state) */
	onStart?: () => void
	/** Called with markdown text on success */
	onExtract: (markdownText: string) => void
	/** Called with error message on failure */
	onError?: (error: string) => void
}

export function QuickExtractButton({
	disabled,
	onStart,
	onExtract,
	onError,
}: QuickExtractButtonProps) {
	const [loading, setLoading] = useState(false)

	const handleExtract = async () => {
		setLoading(true)
		onStart?.()

		try {
			const tabsController = new TabsController()
			const rpc = new RemotePageController(tabsController)

			await tabsController.init('提取表格', {
				includeInitialTab: true,
				experimentalIncludeAllTabs: false,
			})

			// Retry once: content script may not be injected yet on existing tabs
			// after extension reload. A brief wait covers the common race.
			let csCheck = await rpc.ensureContentScript()
			if (csCheck) {
				await new Promise((r) => setTimeout(r, 800))
				csCheck = await rpc.ensureContentScript()
			}
			if (csCheck) {
				throw new Error(
					'⚠️ Content script not loaded. Please refresh the target page (F5) and try again.'
				)
			}

			const extractResult = await rpc.extractTable({
				format: 'markdown',
				includeHeaders: true,
				includeCaption: true,
			})

			if (extractResult.success) {
				onExtract(extractResult.message)
			} else {
				onError?.(extractResult.message)
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err)
			onError?.(`提取失败: ${msg}`)
		} finally {
			setLoading(false)
		}
	}

	return (
		<button
			type="button"
			onClick={handleExtract}
			disabled={disabled || loading}
			className={cn(
				'flex items-center justify-center gap-2 w-full px-3 py-2.5 rounded-lg',
				'border border-blue-500/30 bg-blue-500/10 hover:bg-blue-500/20',
				'text-xs font-medium text-blue-600 dark:text-blue-400',
				'transition-colors cursor-pointer',
				'disabled:opacity-50 disabled:cursor-not-allowed'
			)}
			title="直接提取页面所有表格（无需 LLM）"
		>
			{loading ? <Loader2 className="size-4 animate-spin" /> : <Table2 className="size-4" />}
			<span>{loading ? '提取中...' : '一键提取所有表格'}</span>
			<span className="text-[9px] text-blue-400/70 font-normal">无需 LLM</span>
		</button>
	)
}
