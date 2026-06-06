import {
	AlertTriangle,
	ArrowLeft,
	CheckCircle2,
	Download,
	FileDown,
	Globe,
	History,
	Home,
	LayoutGrid,
	MousePointer2,
	Send,
	Settings,
	Square,
	Table2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { AiChatExporter } from '@/components/AiChatExporter'
import { ConfigPanel } from '@/components/ConfigPanel'
import { ConversationSelector } from '@/components/ConversationSelector'
import { DataTableView } from '@/components/DataTableView'
import { HistoryDetail } from '@/components/HistoryDetail'
import { HistoryList } from '@/components/HistoryList'
import { HomeNav, type SubModule } from '@/components/HomeNav'
import { QuickExtractButton } from '@/components/QuickExtractButton'
import { SessionExportButton } from '@/components/SessionExportButton'
import { SmartProbeButton } from '@/components/SmartProbeButton'
import { TemplateList } from '@/components/TemplateList'
import { TemplateManager } from '@/components/TemplateManager'
import { ActivityCard, ChatTurnCard, EventCard } from '@/components/cards'
import { EmptyState, Logo, MotionOverlay, StatusDot } from '@/components/misc'
import { Button } from '@/components/ui/button'
import {
	InputGroup,
	InputGroupAddon,
	InputGroupButton,
	InputGroupTextarea,
} from '@/components/ui/input-group'
import { parseAgentResultAll } from '@/lib/data-parser'
import { saveSession } from '@/lib/db'
import { ResultMarkdown } from '@/lib/md-renderer'
import { type SessionExportData, fromConversation } from '@/lib/session-export'
import { cn } from '@/lib/utils'

import { RemotePageController } from '../../agent/RemotePageController'
import { TabsController } from '../../agent/TabsController'
import { useAgent } from '../../agent/useAgent'

type View =
	| { name: 'home' }
	| { name: 'chat' }
	| { name: 'chartmaker' }
	| { name: 'webrecorder' }
	| { name: 'ai-chat-exporter' }
	| { name: 'config' }
	| { name: 'history' }
	| { name: 'history-detail'; sessionId: string }
	| { name: 'templates' }

/** A single quick-extract turn (accumulated like chat messages) */
interface QuickExtractTurn {
	id: string
	url: string
	timestamp: number
	result?: string // markdown text on success
	error?: string // error message on failure
}

/** Extract domain from a URL string for page change detection */
function extractDomain(url: string): string {
	try {
		return new URL(url).hostname
	} catch {
		return ''
	}
}

/** Render quick-extract result: tables if available, otherwise markdown */
function renderQuickExtractResult(result: string) {
	const parsed = parseAgentResultAll(result)
	const tables = parsed?.success && parsed.data?.length > 0 ? parsed.data : []
	return tables.length > 0 ? (
		<div className="space-y-3">
			{tables.map((table, i) => (
				<DataTableView key={i} data={table} task={`快速提取 #${i + 1}`} />
			))}
		</div>
	) : (
		<ResultMarkdown text={result} task="快速提取" />
	)
}

/** Render a single quick-extract card (used in merged timeline) */
function renderQuickExtractCard(turn: QuickExtractTurn) {
	const isSuccess = !!turn.result
	const isError = !!turn.error
	return (
		<div key={turn.id} className="rounded-lg border border-border/50 bg-card overflow-hidden">
			<div className="flex items-center gap-2 px-3 py-2 bg-muted/40 border-b border-border/30">
				<Table2 className="size-3.5 text-blue-500 shrink-0" />
				<span className="text-[11px] font-medium text-foreground/80 truncate">
					一键提取所有表格
				</span>
				{turn.url && (
					<span
						className="flex items-center gap-0.5 text-[9px] text-muted-foreground ml-1 truncate max-w-[140px]"
						title={turn.url}
					>
						<Globe className="size-2.5 shrink-0" />
						{truncateUrl(turn.url)}
					</span>
				)}
				<span className="ml-auto shrink-0">
					{isSuccess && (
						<span className="flex items-center gap-0.5 text-[9px] text-green-600 dark:text-green-400">
							<CheckCircle2 className="size-3" />
							成功
						</span>
					)}
					{isError && <span className="text-[9px] text-destructive">失败</span>}
				</span>
			</div>
			<div className="p-3">
				{turn.error && (
					<div className="text-[11px] text-destructive bg-destructive/10 rounded px-2.5 py-2 break-all">
						{turn.error}
					</div>
				)}
				{turn.result && renderQuickExtractResult(turn.result)}
			</div>
		</div>
	)
}

/** Truncate URL for display */
function truncateUrl(url: string, maxLen = 40): string {
	try {
		const u = new URL(url)
		return u.hostname + u.pathname.length > 10
			? u.pathname.slice(0, maxLen - u.hostname.length) + '...'
			: ''
	} catch {
		return url.slice(0, maxLen)
	}
}

export default function App() {
	const [view, setView] = useState<View>({ name: 'home' })
	const [inputValue, setInputValue] = useState('')
	const historyRef = useRef<HTMLDivElement>(null)
	const textareaRef = useRef<HTMLTextAreaElement>(null)
	// Track the URL domain when conversation was last active (for cross-page detection)
	const [lastKnownDomain, setLastKnownDomain] = useState<string | null>(null)

	// Multi-turn quick extract state (accumulates like chat messages)
	const [quickExtracts, setQuickExtracts] = useState<QuickExtractTurn[]>([])
	const [extractingId, setExtractingId] = useState<string | null>(null)

	// Header action loading states (compact icon buttons)
	const [headerExtracting, setHeaderExtracting] = useState(false)
	const [headerProbing, setHeaderProbing] = useState(false)
	const [headerSaving, setHeaderSaving] = useState(false)
	const [sfStage, setSfStage] = useState('')

	const {
		status,
		history,
		activity,
		currentTask,
		config,
		conversation,
		chatTurns,
		execute,
		stop,
		configure,
		newChat,
		restoreConversation,
		appendProbeTurn,
	} = useAgent()

	// Detect current tab URL for cross-page detection
	useEffect(() => {
		if (!chrome.tabs) return
		chrome.tabs
			.query({ active: true, currentWindow: true })
			.then((tabs) => {
				const url = tabs[0]?.url
				if (url && conversation?.turns.length) {
					setLastKnownDomain(extractDomain(url))
				}
			})
			.catch(() => {})
	}, [conversation])

	// Auto-scroll to bottom on new events
	useEffect(() => {
		if (historyRef.current) {
			historyRef.current.scrollTop = historyRef.current.scrollHeight
		}
	}, [history, activity, chatTurns, quickExtracts])

	// Listen for SingleFile progress messages from background
	useEffect(() => {
		const handler = (message: any) => {
			if (message.type === 'SINGLEFILE_PROGRESS') {
				const stageMap: Record<string, string> = {
					injecting: '注入中...',
					saving: '捕获中...',
					downloading: '下载中...',
				}
				setSfStage(stageMap[message.stage] || message.stage)
			}
		}
		chrome.runtime.onMessage.addListener(handler)
		return () => {
			chrome.runtime.onMessage.removeListener(handler)
		}
	}, [])

	const runTask = useCallback(
		(task: string) => {
			const normalizedTask = task.trim()
			if (!normalizedTask || status === 'running') return

			setInputValue('')
			setView({ name: 'chat' })

			execute(normalizedTask).catch((error) => {
				console.error('[SidePanel] Failed to execute task:', error)
			})
		},
		[execute, status]
	)

	const handleSubmit = useCallback(
		(e?: React.SyntheticEvent) => {
			e?.preventDefault()
			runTask(inputValue)
		},
		[inputValue, runTask]
	)

	const handleSelectSubModule = useCallback((mod: SubModule) => {
		if (mod === 'page-analyzer') {
			setView({ name: 'chat' })
		} else if (mod === 'chart-expert') {
			setView({ name: 'chartmaker' })
		} else if (mod === 'webrecorder') {
			setView({ name: 'webrecorder' })
		} else if (mod === 'ai-chat-exporter') {
			setView({ name: 'ai-chat-exporter' })
		}
	}, [])

	const handleGoHome = useCallback(() => {
		setView({ name: 'home' })
	}, [])

	const handleStop = useCallback(() => {
		console.log('[SidePanel] Stopping task...')
		stop()
	}, [stop])

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
			e.preventDefault()
			handleSubmit()
		}
	}

	const handleNewChat = async () => {
		await newChat()
		setLastKnownDomain(null)
		setQuickExtracts([])
		setExtractingId(null)
	}

	const handleSelectConversation = (conv: Parameters<typeof restoreConversation>[0]) => {
		restoreConversation(conv)
		setView({ name: 'chat' })
	}

	// ── Quick Extract callbacks (multi-turn accumulation) ──

	/** Get current tab URL for the extract turn */
	const getCurrentUrl = useCallback(async (): Promise<string> => {
		if (!chrome.tabs) return ''
		try {
			const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
			return tabs[0]?.url ?? ''
		} catch {
			return ''
		}
	}, [])

	/** Ref to track the currently extracting turn ID (avoids stale closure in async callbacks) */
	const extractingIdRef = useRef<string | null>(null)

	const handleQuickExtractStart = useCallback(async () => {
		const id = `qe-${Date.now()}`
		const url = await getCurrentUrl()
		extractingIdRef.current = id // Sync ref immediately
		setExtractingId(id)
		// Prepend an empty loading entry at top (most recent first display)
		setQuickExtracts((prev) => [{ id, url, timestamp: Date.now() }, ...prev])
	}, [getCurrentUrl])

	const handleQuickExtract = useCallback((markdownText: string) => {
		const targetId = extractingIdRef.current // Read from ref (always current)
		extractingIdRef.current = null
		setExtractingId(null)
		if (!targetId) return
		setQuickExtracts((prev) =>
			prev.map((t) => (t.id === targetId ? { ...t, result: markdownText } : t))
		)
	}, [])

	const handleQuickExtractError = useCallback((errorMsg: string) => {
		const targetId = extractingIdRef.current // Read from ref (always current)
		extractingIdRef.current = null
		setExtractingId(null)
		if (!targetId) return
		setQuickExtracts((prev) => prev.map((t) => (t.id === targetId ? { ...t, error: errorMsg } : t)))
	}, [])

	// ── Smart Probe callbacks ──

	const [probing, setProbing] = useState(false)

	const handleSmartProbeStart = useCallback(() => {
		setProbing(true)
	}, [])

	const handleSmartProbeComplete = useCallback(
		(data: { markdown: string; elementDescription: string; xpath: string }) => {
			setProbing(false)
			// Append probe result as a chat turn — keep task label concise
			const shortDesc =
				data.elementDescription.length > 50
					? data.elementDescription.slice(0, 50) + '…'
					: data.elementDescription
			const taskLabel = `探针: ${shortDesc}`
			appendProbeTurn(taskLabel, data.markdown).catch((err) =>
				console.error('[SmartProbe] Failed to append turn:', err)
			)
		},
		[appendProbeTurn]
	)

	const handleSmartProbeError = useCallback((errorMsg: string) => {
		setProbing(false)
		console.error('[SmartProbe] Error:', errorMsg)
	}, [])

	// ── SingleFile save page handler ──

	const handleHeaderSavePage = useCallback(async () => {
		setHeaderSaving(true)
		setSfStage('注入中...')
		try {
			const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
			const tabId = tabs[0]?.id
			if (!tabId) throw new Error('找不到当前标签页')

			// Send save request to PageAgent background
			const response: { success?: boolean; error?: string; filename?: string } =
				await chrome.runtime.sendMessage({
					type: 'SINGLEFILE_SAVE',
					tabId,
				})

			if (response?.success) {
				setSfStage('完成')
				setTimeout(() => {
					setSfStage('')
					setHeaderSaving(false)
				}, 1500)
			} else {
				setSfStage('失败')
				setTimeout(() => {
					setSfStage('')
					setHeaderSaving(false)
				}, 2500)
			}
		} catch (err) {
			setSfStage('失败')
			setTimeout(() => {
				setSfStage('')
				setHeaderSaving(false)
			}, 2500)
		}
	}, [])

	// ── Header compact icon button handlers ──

	/**
	 * Ensure content script is connected, retrying once after a short delay.
	 * Content scripts may not have injected yet if the page was loaded before
	 * the extension was reloaded. A brief wait + retry covers the common race.
	 */
	const ensureContentScriptWithRetry = useCallback(
		async (rpc: RemotePageController): Promise<string | null> => {
			const first = await rpc.ensureContentScript()
			if (!first) return null // connected on first try
			// Retry once after 800ms — common for extension reload + page already open
			await new Promise((r) => setTimeout(r, 800))
			const second = await rpc.ensureContentScript()
			if (!second) return null // connected on second try
			// Still failing — return a shorter, actionable message
			return '⚠️ Content script not loaded. Please refresh the target page (F5) and try again.'
		},
		[]
	)

	const handleHeaderExtract = useCallback(async () => {
		setHeaderExtracting(true)
		handleQuickExtractStart()
		try {
			const tabsController = new TabsController()
			const rpc = new RemotePageController(tabsController)
			await tabsController.init('提取表格', {
				includeInitialTab: true,
				experimentalIncludeAllTabs: false,
			})
			const csCheck = await ensureContentScriptWithRetry(rpc)
			if (csCheck) throw new Error(csCheck)
			const extractResult = await rpc.extractTable({
				format: 'markdown',
				includeHeaders: true,
				includeCaption: true,
			})
			if (extractResult.success) {
				handleQuickExtract(extractResult.message)
			} else {
				handleQuickExtractError(extractResult.message)
			}
		} catch (err) {
			handleQuickExtractError(err instanceof Error ? err.message : String(err))
		} finally {
			setHeaderExtracting(false)
		}
	}, [
		handleQuickExtractStart,
		handleQuickExtract,
		handleQuickExtractError,
		ensureContentScriptWithRetry,
	])

	const handleHeaderProbe = useCallback(async () => {
		setHeaderProbing(true)
		handleSmartProbeStart()
		try {
			const tabsController = new TabsController()
			const rpc = new RemotePageController(tabsController)
			await tabsController.init('智能探针', {
				includeInitialTab: true,
				experimentalIncludeAllTabs: false,
			})
			const csCheck = await ensureContentScriptWithRetry(rpc)
			if (csCheck) throw new Error(csCheck)
			const rawResult = await rpc.probeElement({
				format: 'markdown',
				maxDepth: 10,
				maxTextLength: 5000,
			})
			if (rawResult.success) {
				const probeResult = JSON.parse(rawResult.message)
				handleSmartProbeComplete({
					markdown: probeResult.markdown ?? '',
					elementDescription: probeResult.elementDescription ?? 'unknown',
					xpath: probeResult.xpath ?? '',
				})
			} else {
				handleSmartProbeError(rawResult.message || 'Unknown error')
			}
		} catch (err) {
			handleSmartProbeError(err instanceof Error ? err.message : String(err))
		} finally {
			setHeaderProbing(false)
		}
	}, [
		handleSmartProbeStart,
		handleSmartProbeComplete,
		handleSmartProbeError,
		ensureContentScriptWithRetry,
	])

	// Determine if we're in cross-page context
	const isCrossPage =
		lastKnownDomain &&
		conversation &&
		conversation.turns.length > 0 &&
		lastKnownDomain !== extractDomain(window.location.href || '')

	// Build export data that includes both conversation turns AND quick extracts
	const buildExportData = useCallback((): SessionExportData => {
		if (conversation) {
			// Always include quick extracts alongside conversation turns in export
			return {
				...fromConversation(conversation),
				quickExtracts: quickExtracts.length > 0 ? quickExtracts : undefined,
			}
		}

		// No conversation — build synthetic data from quick extracts
		// Reverse to chronological order (oldest-first) so export matches UI display
		const ordered = [...quickExtracts].reverse()
		const now = Date.now()
		return {
			title: '快速提取会话',
			turns: ordered.map((qe, i) => ({
				id: qe.id,
				task: `一键提取表格 #${i + 1}`,
				result: qe.result ?? qe.error ?? '(提取中...)',
				success: !!qe.result,
				timestamp: qe.timestamp ?? now,
				stepCount: undefined,
			})),
			createdAt: ordered[0]?.timestamp ?? now,
			lastActiveAt: ordered[ordered.length - 1]?.timestamp ?? now,
		}
	}, [conversation, quickExtracts])

	// Merge quick-extracts + chat-turns into a single chronological timeline
	type TimelineItem =
		| { kind: 'qe'; ts: number; turn: QuickExtractTurn }
		| { kind: 'turn'; ts: number; turn: import('../../lib/db').ChatTurn; index: number }

	const timeline = useMemo<TimelineItem[]>(() => {
		const items: TimelineItem[] = [
			...quickExtracts
				.filter((t) => t.result != null || t.error != null)
				.map((t) => ({ kind: 'qe' as const, ts: t.timestamp, turn: t })),
			...chatTurns.map((t, i) => ({
				kind: 'turn' as const,
				ts: t.timestamp,
				turn: t,
				index: i,
			})),
		]
		items.sort((a, b) => a.ts - b.ts)
		return items
	}, [quickExtracts, chatTurns])

	// --- View routing ---

	if (view.name === 'home') {
		return <HomeNav onSelect={handleSelectSubModule} />
	}

	if (view.name === 'chartmaker') {
		return (
			<div className="flex flex-col h-screen bg-background">
				<header className="flex items-center gap-2 border-b px-3 py-2">
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={handleGoHome}
						className="cursor-pointer"
						aria-label="返回首页"
						title="返回首页"
					>
						<Home className="size-4" />
					</Button>
					<span className="text-sm font-medium text-foreground">图表制作专家</span>
				</header>
				<main className="flex-1">
					<iframe
						src={chrome.runtime.getURL('chartmaker/index.html')}
						className="w-full h-full border-0"
						title="图表制作专家"
					/>
				</main>
			</div>
		)
	}

	if (view.name === 'webrecorder') {
		return (
			<div className="flex flex-col h-screen bg-background">
				<header className="flex items-center gap-2 border-b px-3 py-2">
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={handleGoHome}
						className="cursor-pointer"
						aria-label="返回首页"
						title="返回首页"
					>
						<Home className="size-4" />
					</Button>
					<span className="text-sm font-medium text-foreground">网页操作录制</span>
				</header>
				<main className="flex-1">
					<iframe
						src={chrome.runtime.getURL('webrecorder/sidepanel.html')}
						className="w-full h-full border-0"
						title="网页操作录制"
					/>
				</main>
			</div>
		)
	}

	if (view.name === 'ai-chat-exporter') {
		return <AiChatExporter onBack={handleGoHome} />
	}

	if (view.name === 'config') {
		return (
			<ConfigPanel
				config={config}
				onSave={async (newConfig) => {
					await configure(newConfig)
					setView({ name: 'chat' })
				}}
				onClose={() => setView({ name: 'chat' })}
			/>
		)
	}

	if (view.name === 'history') {
		return (
			<HistoryList
				onSelect={(id) => setView({ name: 'history-detail', sessionId: id })}
				onBack={() => setView({ name: 'chat' })}
				onRerun={runTask}
			/>
		)
	}

	if (view.name === 'history-detail') {
		return (
			<HistoryDetail
				sessionId={view.sessionId}
				onBack={() => setView({ name: 'history' })}
				onRerun={runTask}
				onContinueConversation={handleSelectConversation}
			/>
		)
	}

	if (view.name === 'templates') {
		return <TemplateManager onBack={() => setView({ name: 'chat' })} />
	}

	// --- Chat view ---

	const isRunning = status === 'running'
	// Only count quick-extracts with actual results (not in-flight loading entries)
	const hasValidExtracts = quickExtracts.some((t) => t.result != null || t.error != null)
	const hasConversationHistory = chatTurns.length > 0

	// hasContent: treat empty string currentTask same as null/undefined
	const _hasContent =
		hasValidExtracts ||
		chatTurns.length > 0 ||
		(currentTask != null && currentTask !== '') ||
		history.length > 0 ||
		isRunning

	return (
		<div className="relative flex flex-col h-screen bg-background">
			<MotionOverlay active={isRunning} />
			{/* Header — logo + conversation + nav only */}
			<header className="flex items-center justify-between border-b px-3 py-2">
				<div className="flex items-center gap-2 min-w-0">
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={handleGoHome}
						className="cursor-pointer shrink-0"
						aria-label="返回首页"
						title="返回首页"
					>
						<Home className="size-3.5" />
					</Button>
					<Logo className="size-5 shrink-0" />
					<ConversationSelector
						conversation={conversation}
						onSelect={handleSelectConversation}
						onNewChat={handleNewChat}
					/>
				</div>
				<div className="flex items-center gap-1 shrink-0">
					<StatusDot status={status} />
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={() => setView({ name: 'history' })}
						className="cursor-pointer"
						aria-label="历史记录"
						title="历史记录"
					>
						<History className="size-3.5" />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={() => setView({ name: 'config' })}
						className="cursor-pointer"
						aria-label="设置"
						title="设置"
					>
						<Settings className="size-3.5" />
					</Button>
				</div>
			</header>

			{/* Toolbar — left: page actions | right: tools */}
			<div className="flex items-center justify-between border-b px-3 py-1.5 bg-muted/20">
				<div className="flex items-center gap-1.5">
					<Button
						variant="ghost"
						size="sm"
						onClick={handleHeaderExtract}
						disabled={isRunning || headerExtracting}
						className={cn(
							'cursor-pointer text-[11px] h-6 px-2 gap-1',
							'text-blue-600 dark:text-blue-400 hover:bg-blue-500/10'
						)}
					>
						{headerExtracting ? (
							<div className="size-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
						) : (
							<Table2 className="size-3.5" />
						)}
						<span>提取表格</span>
					</Button>
					<Button
						variant="ghost"
						size="sm"
						onClick={handleHeaderProbe}
						disabled={isRunning || headerProbing}
						className={cn(
							'cursor-pointer text-[11px] h-6 px-2 gap-1',
							'text-purple-600 dark:text-purple-400 hover:bg-purple-500/10'
						)}
					>
						{headerProbing ? (
							<div className="size-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
						) : (
							<MousePointer2 className="size-3.5" />
						)}
						<span>智能探针(选择元素)</span>
					</Button>
					<Button
						variant="ghost"
						size="sm"
						onClick={handleHeaderSavePage}
						disabled={isRunning || headerSaving}
						className={cn(
							'cursor-pointer text-[11px] h-6 px-2 gap-1',
							'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10'
						)}
					>
						{headerSaving ? (
							<div className="size-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
						) : (
							<FileDown className="size-3.5" />
						)}
						<span>{headerSaving && sfStage ? sfStage : '保存网页'}</span>
					</Button>
				</div>
				<div className="flex items-center gap-1.5">
					{_hasContent && (
						<SessionExportButton
							data={buildExportData()}
							trigger={<Download className="size-3.5" />}
							triggerClassName="cursor-pointer p-1 hover:bg-muted rounded-sm transition-colors"
						/>
					)}
					<Button
						variant="ghost"
						size="icon-sm"
						onClick={() => setView({ name: 'templates' })}
						className="cursor-pointer"
						aria-label="模板管理"
						title="模板管理"
					>
						<LayoutGrid className="size-3.5" />
					</Button>
				</div>
			</div>

			{/* Content */}
			<main className="flex-1 overflow-hidden flex flex-col">
				{/* Cross-page notice banner */}
				{isCrossPage && (
					<div className="flex items-center gap-2 px-3 py-1.5 bg-amber-500/10 border-b border-amber-500/30 text-amber-600 dark:text-amber-400 text-[10px]">
						<AlertTriangle className="size-3 shrink-0" />
						<span>当前页面可能与之前对话的网页不同，上下文可能不完全匹配</span>
					</div>
				)}

				{/* Current task bar */}
				{currentTask && (
					<div className="border-b px-3 py-2 bg-muted/30">
						<div className="text-[10px] text-muted-foreground uppercase tracking-wide">
							当前任务
						</div>
						<div className="text-xs font-medium truncate" title={currentTask}>
							{currentTask}
						</div>
					</div>
				)}

				{/* History area */}
				<div ref={historyRef} className="flex-1 overflow-y-auto p-3 space-y-2">
					{/* Welcome / empty state — shown only when no content at all */}
					{!_hasContent && (
						<EmptyState>
							<TemplateList onSelect={runTask} disabled={isRunning} />
							<div className="mt-3 pt-3 border-t border-border/50 w-full max-w-sm">
								<QuickExtractButton
									disabled={isRunning}
									onStart={handleQuickExtractStart}
									onExtract={handleQuickExtract}
									onError={handleQuickExtractError}
								/>
							</div>
							<div className="mt-2 w-full max-w-sm">
								<SmartProbeButton
									disabled={isRunning}
									onStart={handleSmartProbeStart}
									onProbeComplete={handleSmartProbeComplete}
									onError={handleSmartProbeError}
								/>
							</div>
						</EmptyState>
					)}

					{/* ── Merged timeline (quick-extracts + chat-turns, sorted by timestamp) ── */}
					{timeline.map((item) =>
						item.kind === 'turn' ? (
							<ChatTurnCard key={item.turn.id} turn={item.turn} index={item.index} />
						) : (
							renderQuickExtractCard(item.turn)
						)
					)}

					{/* Quick Extract loading indicator (not yet completed) */}
					{extractingId &&
						quickExtracts.some((t) => t.id === extractingId && !t.result && !t.error) && (
							<div className="rounded-lg border border-border/50 bg-card overflow-hidden">
								<div className="flex items-center gap-2 px-3 py-2 bg-muted/40 border-b border-border/30">
									<Table2 className="size-3.5 text-blue-500 shrink-0" />
									<span className="text-[11px] font-medium text-foreground/80 truncate">
										一键提取所有表格
									</span>
									<span className="ml-auto">
										<span className="text-[9px] text-blue-500 animate-pulse">提取中...</span>
									</span>
								</div>
								<div className="p-3">
									<div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
										<div className="size-3 border-2 border-current border-t-transparent rounded-full animate-spin"></div>
										正在提取当前页面表格...
									</div>
								</div>
							</div>
						)}

					{/* Action buttons — shown after timeline when there's content */}
					{_hasContent && (
						<div className="flex flex-col gap-2 mt-3 pt-3 border-t border-border/50">
							<div className="w-full max-w-sm mx-auto">
								<QuickExtractButton
									disabled={isRunning || extractingId !== null}
									onStart={handleQuickExtractStart}
									onExtract={handleQuickExtract}
									onError={handleQuickExtractError}
								/>
							</div>
							<div className="w-full max-w-sm mx-auto">
								<SmartProbeButton
									disabled={isRunning || probing}
									onStart={handleSmartProbeStart}
									onProbeComplete={handleSmartProbeComplete}
									onError={handleSmartProbeError}
								/>
							</div>
						</div>
					)}

					{/* Current execution events */}
					{history.map((event, index) => (
						<EventCard key={index} event={event} currentTask={currentTask} />
					))}

					{/* Activity indicator at bottom */}
					{activity && <ActivityCard activity={activity} />}
				</div>
			</main>

			{/* Input */}
			<footer className="border-t p-3">
				<InputGroup className="relative rounded-lg">
					<InputGroupTextarea
						ref={textareaRef}
						placeholder={
							hasConversationHistory ? '继续提问...（回车发送）' : '输入任务描述...（回车发送）'
						}
						value={inputValue}
						onChange={(e) => setInputValue(e.target.value)}
						onKeyDown={handleKeyDown}
						disabled={isRunning}
						className="text-xs pr-12 min-h-10"
					/>
					<InputGroupAddon align="inline-end" className="absolute bottom-0 right-0">
						{isRunning ? (
							<InputGroupButton
								size="icon-sm"
								variant="destructive"
								onClick={handleStop}
								className="size-7"
								aria-label="停止任务"
								title="停止任务"
							>
								<Square className="size-3" />
							</InputGroupButton>
						) : (
							<InputGroupButton
								size="icon-sm"
								variant="default"
								onClick={() => handleSubmit()}
								disabled={!inputValue.trim()}
								className="size-7 cursor-pointer"
								aria-label="发送"
								title="发送"
							>
								<Send className="size-3" />
							</InputGroupButton>
						)}
					</InputGroupAddon>
				</InputGroup>
			</footer>
		</div>
	)
}
