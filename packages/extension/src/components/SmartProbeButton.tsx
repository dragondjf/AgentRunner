/**
 * SmartProbeButton — Smart probe trigger button
 *
 * Like Chrome F12 DevTools element inspector: clicking this button enters
 * "pick mode" on the target page, where the user can hover over and click
 * any element. The selected element's content is then auto-extracted as
 * Markdown and returned via callbacks.
 *
 * Architecture: Pure trigger + callback pattern (same as QuickExtractButton).
 *   - onStart: called when probing begins (for loading UI state)
 *   - onProbeComplete: called with { markdown, elementDescription, xpath, metadata } on success
 *   - onError: called with error message string on failure
 */
import { Loader2, MousePointer2 } from 'lucide-react'
import { useState } from 'react'

import { cn } from '@/lib/utils'

import { RemotePageController } from '../agent/RemotePageController'
import { TabsController } from '../agent/TabsController'

interface SmartProbeResult {
	markdown: string
	elementDescription: string
	xpath: string
	metadata: {
		sourceUrl: string
		extractedAt: string
		elementType: string
		childCount: number
		textLength: number
		hasTables: boolean
		hasLinks: boolean
		hasImages: boolean
	}
}

interface SmartProbeButtonProps {
	disabled?: boolean
	/** Called when probing starts (picker mode activated on page) */
	onStart?: () => void
	/** Called with extracted content on success */
	onProbeComplete: (data: SmartProbeResult) => void
	/** Called with error message on failure */
	onError?: (error: string) => void
}

export function SmartProbeButton({
	disabled,
	onStart,
	onProbeComplete,
	onError,
}: SmartProbeButtonProps) {
	const [loading, setLoading] = useState(false)

	const handleProbe = async () => {
		setLoading(true)
		onStart?.()

		try {
			const tabsController = new TabsController()
			const rpc = new RemotePageController(tabsController)

			await tabsController.init('Smart Probe', {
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

			// Call probeElement - this triggers the element picker on the page
			// The user can hover over elements and click to select one
			const rawResult = await rpc.probeElement({
				format: 'markdown',
				maxDepth: 10,
				maxTextLength: 5000,
			})

			if (rawResult.success) {
				// Parse the ProbeResult from the serialized JSON message
				const probeResult = JSON.parse(rawResult.message)
				onProbeComplete({
					markdown: probeResult.markdown ?? '',
					elementDescription: probeResult.elementDescription ?? 'unknown',
					xpath: probeResult.xpath ?? '',
					metadata: probeResult.metadata ?? {},
				})
			} else {
				// Try to parse error details from JSON message
				let errorMsg = rawResult.message || 'Unknown error'
				try {
					const parsed = JSON.parse(errorMsg)
					if (parsed.error) errorMsg = parsed.error
				} catch {
					// Not JSON, use raw message
				}
				onError?.(errorMsg)
			}
		} catch (err) {
			const msg = err instanceof Error ? err.message : String(err)
			onError?.(`Probe failed: ${msg}`)
		} finally {
			setLoading(false)
		}
	}

	return (
		<button
			type="button"
			onClick={handleProbe}
			disabled={disabled || loading}
			className={cn(
				'flex items-center justify-center gap-2 w-full px-3 py-2.5 rounded-lg',
				'border border-purple-500/30 bg-purple-500/10 hover:bg-purple-500/20',
				'text-xs font-medium text-purple-600 dark:text-purple-400',
				'transition-colors cursor-pointer',
				'disabled:opacity-50 disabled:cursor-not-allowed'
			)}
			title="Pick any element on the page and extract its content as Markdown"
		>
			{loading ? <Loader2 className="size-4 animate-spin" /> : <MousePointer2 className="size-4" />}
			<span>{loading ? '选择页面元素...' : '智能探针(选择元素获取数据)'}</span>
			<span className="text-[9px] text-purple-400/70 font-normal">F12-style</span>
		</button>
	)
}
