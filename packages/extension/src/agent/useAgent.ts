/**
 * React hook for using AgentController with multi-turn conversation support.
 */
import type {
	AgentActivity,
	AgentStatus,
	ExecutionResult,
	HistoricalEvent,
	SupportedLanguage,
} from '@page-agent/core'
import type { LLMConfig } from '@page-agent/llms'
import { useCallback, useEffect, useRef, useState } from 'react'

import {
	type ChatTurn,
	type ConversationRecord,
	appendTurn,
	createConversation,
	saveSession,
} from '../lib/db'
import { MultiPageAgent } from './MultiPageAgent'
import { DEMO_CONFIG, migrateLegacyEndpoint } from './constants'

/** Language preference: undefined means follow system */
export type LanguagePreference = SupportedLanguage | undefined

export interface AdvancedConfig {
	maxSteps?: number
	systemInstruction?: string
	experimentalLlmsTxt?: boolean
	experimentalIncludeAllTabs?: boolean
	disableNamedToolChoice?: boolean
}

export interface ExtConfig extends LLMConfig, AdvancedConfig {
	language?: LanguagePreference
}

// ── Context building config ──

const MAX_TURNS_CONTEXT = 8
const MAX_RESULT_CHARS = 500
const TOTAL_CONTEXT_LIMIT = 4000

export interface UseAgentResult {
	status: AgentStatus
	history: HistoricalEvent[]
	activity: AgentActivity | null
	currentTask: string
	config: ExtConfig | null
	// Multi-turn state
	conversation: ConversationRecord | null
	chatTurns: ChatTurn[]
	// Actions
	execute: (task: string) => Promise<ExecutionResult>
	stop: () => void
	configure: (config: ExtConfig) => Promise<void>
	newChat: () => Promise<ConversationRecord>
	restoreConversation: (conv: ConversationRecord) => void
}

/**
 * Build enriched task by prepending previous Q&A turns as text context.
 * This is the core of the zero-core-change multi-turn strategy.
 */
function buildEnrichedTask(task: string, turns: ChatTurn[]): string {
	if (turns.length === 0) return task

	const recentTurns = turns.slice(-MAX_TURNS_CONTEXT)
	let context = '[之前的对话历史]\n'

	for (let i = 0; i < recentTurns.length; i++) {
		const t = recentTurns[i]
		context += `\n--- 第${i + 1}轮 ---\n`
		context += `用户问题：${t.task}\n`
		const truncatedResult =
			t.result.length > MAX_RESULT_CHARS ? t.result.slice(0, MAX_RESULT_CHARS) + '...' : t.result
		context += `分析结果：${truncatedResult}\n`
	}

	if (context.length > TOTAL_CONTEXT_LIMIT) {
		// Aggressive truncation: keep only last half of turns
		const half = Math.ceil(recentTurns.length / 2)
		const kept = recentTurns.slice(half)
		context = '[之前的对话历史（已精简）]\n'
		for (let i = 0; i < kept.length; i++) {
			const t = kept[i]
			context += `\n--- 第${i + half + 1}轮 ---\n`
			context += `用户问题：${t.task}\n`
			context += `分析结果：${t.result.slice(0, MAX_RESULT_CHARS)}\n`
		}
	}

	return `${context}\n\n[当前任务] ${task}`
}

/**
 * Extract final result text from history events.
 * Looks for the last 'done' action in the step events.
 */
function extractResultFromHistory(history: HistoricalEvent[]): {
	text: string
	success: boolean
	stepCount: number
} {
	const doneEvent = [...history]
		.reverse()
		.find((e) => e.type === 'step' && (e as { action?: { name?: string } }).action?.name === 'done')
	if (!doneEvent || doneEvent.type !== 'step') {
		const errorEvent = history.find((e) => e.type === 'error')
		return {
			text: errorEvent?.type === 'error' ? errorEvent.message : '无结果',
			success: false,
			stepCount: history.filter((e) => e.type === 'step').length,
		}
	}
	const action = (doneEvent as { action: { input?: unknown } }).action
	const input = action.input as { text?: string; success?: boolean } | undefined
	return {
		text: input?.text ?? (doneEvent as { action: { output?: string } }).action.output ?? '',
		success: input?.success ?? true,
		stepCount: history.filter((e) => e.type === 'step').length,
	}
}

export function useAgent(): UseAgentResult {
	const agentRef = useRef<MultiPageAgent | null>(null)
	const [status, setStatus] = useState<AgentStatus>('idle')
	const [history, setHistory] = useState<HistoricalEvent[]>([])
	const [activity, setActivity] = useState<AgentActivity | null>(null)
	const [currentTask, setCurrentTask] = useState('')
	const [config, setConfig] = useState<ExtConfig | null>(null)

	// Multi-turn state
	const [conversation, setConversation] = useState<ConversationRecord | null>(null)
	const [chatTurns, setChatTurns] = useState<ChatTurn[]>([])

	// Track if current execution was aborted (to skip turn append)
	const abortedRef = useRef(false)

	useEffect(() => {
		chrome.storage.local.get(['llmConfig', 'language', 'advancedConfig']).then((result) => {
			let llmConfig = (result.llmConfig as LLMConfig) ?? DEMO_CONFIG
			const language = (result.language as SupportedLanguage) || undefined
			const advancedConfig = (result.advancedConfig as AdvancedConfig) ?? {}

			const migrated = migrateLegacyEndpoint(llmConfig)
			if (migrated !== llmConfig) {
				llmConfig = migrated
				chrome.storage.local.set({ llmConfig: migrated })
			} else if (!result.llmConfig) {
				chrome.storage.local.set({ llmConfig: DEMO_CONFIG })
			}

			setConfig({ ...llmConfig, ...advancedConfig, language })
		})
	}, [])

	useEffect(() => {
		if (!config) return

		const { systemInstruction, ...agentConfig } = config
		const agent = new MultiPageAgent({
			...agentConfig,
			instructions: systemInstruction ? { system: systemInstruction } : undefined,
		})
		agentRef.current = agent

		const handleStatusChange = (e: Event) => {
			const newStatus = agent.status as AgentStatus
			setStatus(newStatus)
			if (newStatus === 'idle' || newStatus === 'completed' || newStatus === 'error') {
				setActivity(null)
			}
		}

		const handleHistoryChange = (e: Event) => {
			setHistory([...agent.history])
		}

		const handleActivity = (e: Event) => {
			const newActivity = (e as CustomEvent).detail as AgentActivity
			setActivity(newActivity)
		}

		agent.addEventListener('statuschange', handleStatusChange)
		agent.addEventListener('historychange', handleHistoryChange)
		agent.addEventListener('activity', handleActivity)

		return () => {
			agent.removeEventListener('statuschange', handleStatusChange)
			agent.removeEventListener('historychange', handleHistoryChange)
			agent.removeEventListener('activity', handleActivity)
			agent.dispose()
		}
	}, [config])

	// Auto-persist turn when task finishes
	const prevStatusRef = useRef(status)
	const rawTaskRef = useRef('')
	useEffect(() => {
		const prev = prevStatusRef.current
		prevStatusRef.current = status

		// Task completed or errored → persist session + append turn
		if (
			prev === 'running' &&
			(status === 'completed' || status === 'error') &&
			history.length > 0 &&
			rawTaskRef.current
		) {
			const taskText = rawTaskRef.current
			rawTaskRef.current = ''

			// Always save session record for detailed archive
			saveSession({
				task: taskText,
				history,
				status: status === 'completed' ? 'completed' : 'error',
				conversationId: conversation?.id,
			}).catch((err) => console.error('[useAgent] Failed to save session:', err))

			// Append chat turn (skip if aborted)
			if (!abortedRef.current && conversation) {
				const { text, success, stepCount } = extractResultFromHistory(history)
				const newTurn: Omit<ChatTurn, 'id'> = {
					task: taskText,
					result: text,
					success,
					timestamp: Date.now(),
					stepCount,
				}
				appendTurn(conversation.id, newTurn)
					.then((updated) => {
						if (updated) {
							setConversation({ ...updated })
							setChatTurns([...updated.turns])
						}
					})
					.catch((err) => console.error('[useAgent] Failed to append turn:', err))
			}

			abortedRef.current = false
		}
	}, [status, history, conversation])

	const execute = useCallback(
		async (task: string) => {
			const agent = agentRef.current
			if (!agent) throw new Error('Agent not initialized')

			// Auto-create conversation on first message if none active
			let conv = conversation
			if (!conv) {
				conv = await createConversation('新对话')
				setConversation(conv)
				setChatTurns([])
			}

			const enrichedTask = buildEnrichedTask(task, chatTurns)
			rawTaskRef.current = task
			abortedRef.current = false
			setCurrentTask(task)
			setHistory([])

			return agent.execute(enrichedTask)
		},
		[conversation, chatTurns]
	)

	const stop = useCallback(() => {
		abortedRef.current = true
		agentRef.current?.stop()
	}, [])

	const configure = useCallback(
		async ({
			language,
			maxSteps,
			systemInstruction,
			experimentalLlmsTxt,
			experimentalIncludeAllTabs,
			disableNamedToolChoice,
			...llmConfig
		}: ExtConfig) => {
			await chrome.storage.local.set({ llmConfig })
			if (language) {
				await chrome.storage.local.set({ language })
			} else {
				await chrome.storage.local.remove('language')
			}
			const advancedConfig: AdvancedConfig = {
				maxSteps,
				systemInstruction,
				experimentalLlmsTxt,
				experimentalIncludeAllTabs,
				disableNamedToolChoice,
			}
			await chrome.storage.local.set({ advancedConfig })
			setConfig({ ...llmConfig, ...advancedConfig, language })
		},
		[]
	)

	/** Start a fresh conversation */
	const newChat = useCallback(async (): Promise<ConversationRecord> => {
		const conv = await createConversation('新对话')
		setConversation(conv)
		setChatTurns([])
		setCurrentTask('')
		setHistory([])
		return conv
	}, [])

	/** Restore an existing conversation */
	const restoreConversation = useCallback((conv: ConversationRecord) => {
		setConversation(conv)
		setChatTurns([...conv.turns])
		setCurrentTask('')
		setHistory([])
	}, [])

	return {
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
	}
}
