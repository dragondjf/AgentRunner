import {
	AlertTriangle,
	CheckCircle2,
	Download,
	Globe,
	History,
	LayoutGrid,
	Send,
	Settings,
	Square,
	Table2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ConfigPanel } from '@/components/ConfigPanel'
import { ConversationSelector } from '@/components/ConversationSelector'
import { DataTableView } from '@/components/DataTableView'
import { HistoryDetail } from '@/components/HistoryDetail'
import { HistoryList } from '@/components/HistoryList'
import { QuickExtractButton } from '@/components/QuickExtractButton'
import { SessionExportButton } from '@/components/SessionExportButton'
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

import { useAgent } from '../../agent/useAgent'

type View =
	| { name: 'chat' }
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
	const [view, setView] = useState<View>({ name: 'chat' })
	const [inputValue, setInputValue] = useState('')
	const historyRef = useRef<HTMLDivElement>(null)
	const textareaRef = useRef<HTMLTextAreaElement>(null)
	// Track the URL domain when conversation was last active (for cross-page detection)
	const [lastKnownDomain, setLastKnownDomain] = useState<string | null>(null)

	// Multi-turn quick extract state (accumulates like chat messages)
	const [quickExtracts, setQuickExtracts] = useState<QuickExtractTurn[]>([])
	const [extractingId, setExtractingId] = useState<string | null>(null)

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

	// Determine if we're in cross-page context
	const isCrossPage =
		lastKnownDomain &&
		conversation &&
		conversation.turns.length > 0 &&
		lastKnownDomain !== extractDomain(window.location.href || '')

	// Build export data that includes both conversation turns AND quick extracts
	const buildExportData = useCallback((): SessionExportData => {
		if (conversation) return fromConversation(conversation)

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

	// --- View routing ---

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
			{/* Header */}
			<header className="flex items-center justify-between border-b px-3 py-2">
				<div className="flex items-center gap-2 min-w-0">
					<Logo className="size-5 shrink-0" />
					<ConversationSelector
						conversation={conversation}
						onSelect={handleSelectConversation}
						onNewChat={handleNewChat}
					/>
				</div>
				<div className="flex items-center gap-1 shrink-0">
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
					{_hasContent && (
						<SessionExportButton
							data={buildExportData()}
							trigger={<Download className="size-3.5" />}
							triggerClassName="cursor-pointer p-1 hover:bg-muted rounded-sm transition-colors"
						/>
					)}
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
						</EmptyState>
					)}

					{/* ── Quick Extract Turns (newest first, rendered chronologically) ── */}
					{[...quickExtracts].reverse().map((turn) => {
						const isLoading = turn.id === extractingId
						const isSuccess = !!turn.result
						const isError = !!turn.error && !isLoading

						return (
							<div
								key={turn.id}
								className="rounded-lg border border-border/50 bg-card overflow-hidden"
							>
								{/* Card header */}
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
										{isLoading && (
											<span className="text-[9px] text-blue-500 animate-pulse">提取中...</span>
										)}
										{isSuccess && (
											<span className="flex items-center gap-0.5 text-[9px] text-green-600 dark:text-green-400">
												<CheckCircle2 className="size-3" />
												成功
											</span>
										)}
										{isError && <span className="text-[9px] text-destructive">失败</span>}
									</span>
								</div>

								{/* Card body */}
								<div className="p-3">
									{isLoading && !turn.result && (
										<div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
											<div className="size-3 border-2 border-current border-t-transparent rounded-full animate-spin" />
											正在提取当前页面表格...
										</div>
									)}
									{turn.error && !isLoading && (
										<div className="text-[11px] text-destructive bg-destructive/10 rounded px-2.5 py-2 break-all">
											{turn.error}
										</div>
									)}
									{turn.result && renderQuickExtractResult(turn.result)}
								</div>
							</div>
						)
					})}

					{/* "New extraction" button after existing results — only when not in empty state (EmptyState has its own) */}
					{_hasContent && quickExtracts.length > 0 && (
						<div className="w-full max-w-sm mx-auto">
							<QuickExtractButton
								disabled={isRunning || extractingId !== null}
								onStart={handleQuickExtractStart}
								onExtract={handleQuickExtract}
								onError={handleQuickExtractError}
							/>
						</div>
					)}

					{/* Historical Q&A turns (multi-turn) */}
					{hasConversationHistory &&
						chatTurns.map((turn, index) => (
							<ChatTurnCard key={turn.id} turn={turn} index={index} />
						))}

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
