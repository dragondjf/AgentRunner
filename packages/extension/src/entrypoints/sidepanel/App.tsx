import { AlertTriangle, Download, History, LayoutGrid, Send, Settings, Square } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { ConfigPanel } from '@/components/ConfigPanel'
import { ConversationSelector } from '@/components/ConversationSelector'
import { HistoryDetail } from '@/components/HistoryDetail'
import { HistoryList } from '@/components/HistoryList'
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
import { saveSession } from '@/lib/db'
import { fromConversation } from '@/lib/session-export'

import { useAgent } from '../../agent/useAgent'

type View =
	| { name: 'chat' }
	| { name: 'config' }
	| { name: 'history' }
	| { name: 'history-detail'; sessionId: string }
	| { name: 'templates' }

/** Extract domain from a URL string for page change detection */
function extractDomain(url: string): string {
	try {
		return new URL(url).hostname
	} catch {
		return ''
	}
}

export default function App() {
	const [view, setView] = useState<View>({ name: 'chat' })
	const [inputValue, setInputValue] = useState('')
	const historyRef = useRef<HTMLDivElement>(null)
	const textareaRef = useRef<HTMLTextAreaElement>(null)
	// Track the URL domain when conversation was last active (for cross-page detection)
	const [lastKnownDomain, setLastKnownDomain] = useState<string | null>(null)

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

	// Detect current tab URL for cross-page warning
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
	}, [history, activity, chatTurns])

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
	}

	const handleSelectConversation = (conv: Parameters<typeof restoreConversation>[0]) => {
		restoreConversation(conv)
		setView({ name: 'chat' })
	}

	// Determine if we're in cross-page context
	const isCrossPage =
		lastKnownDomain &&
		conversation &&
		conversation.turns.length > 0 &&
		lastKnownDomain !== extractDomain(window.location.href || '')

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
	const showEmptyState =
		chatTurns.length === 0 && !currentTask && history.length === 0 && !isRunning
	const hasConversationHistory = chatTurns.length > 0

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
					{hasConversationHistory && conversation && (
						<SessionExportButton
							data={fromConversation(conversation)}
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
					{showEmptyState && (
						<EmptyState>
							<TemplateList onSelect={runTask} disabled={isRunning} />
						</EmptyState>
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
