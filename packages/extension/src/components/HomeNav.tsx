import { BarChart3, FileText, Globe, Sparkles, Video } from 'lucide-react'

import { cn } from '@/lib/utils'

export type SubModule = 'page-analyzer' | 'chart-expert' | 'webrecorder' | 'ai-chat-exporter'

interface HomeNavProps {
	onSelect: (module: SubModule) => void
}

interface ModuleCard {
	id: SubModule
	icon: React.ElementType
	title: string
	description: string
	colorClass: string
	bgClass: string
}

const modules: ModuleCard[] = [
	{
		id: 'page-analyzer',
		icon: Globe,
		title: '网页分析助手',
		description: 'AI 驱动的网页内容分析、表格提取、智能探针等自动化工具',
		colorClass: 'text-blue-600 dark:text-blue-400',
		bgClass: 'hover:bg-blue-500/10 border-blue-500/20 hover:border-blue-500/40',
	},
	{
		id: 'chart-expert',
		icon: BarChart3,
		title: '图表制作专家',
		description: '导入 CSV/Excel/TSV 数据，生成专业的柱状图、折线图、饼图等可视化图表',
		colorClass: 'text-emerald-600 dark:text-emerald-400',
		bgClass: 'hover:bg-emerald-500/10 border-emerald-500/20 hover:border-emerald-500/40',
	},
	{
		id: 'webrecorder',
		icon: Video,
		title: '网页操作录制',
		description: '一键录制浏览器操作（截图+点击），支持 HAR 网络监控，导出 Markdown/Word/PDF',
		colorClass: 'text-orange-600 dark:text-orange-400',
		bgClass: 'hover:bg-orange-500/10 border-orange-500/20 hover:border-orange-500/40',
	},
	{
		id: 'ai-chat-exporter',
		icon: FileText,
		title: 'AI对话导出',
		description: '一键导出 DeepSeek/元宝/ChatGPT 等 AI 对话为 Markdown，保留代码、表格、思考过程',
		colorClass: 'text-violet-600 dark:text-violet-400',
		bgClass: 'hover:bg-violet-500/10 border-violet-500/20 hover:border-violet-500/40',
	},
]

export function HomeNav({ onSelect }: HomeNavProps) {
	return (
		<div className="flex flex-col h-screen bg-background">
			{/* Header */}
			<header className="flex items-center justify-center border-b px-4 py-4">
				<div className="flex items-center gap-2.5">
					<div className="flex items-center justify-center size-9 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 shadow-md">
						<Sparkles className="size-5 text-white" />
					</div>
					<div className="text-center">
						<h1 className="text-base font-bold text-foreground leading-tight">工具箱</h1>
						<p className="text-[11px] text-muted-foreground leading-tight">选择功能模块开始使用</p>
					</div>
				</div>
			</header>

			{/* Cards */}
			<main className="flex-1 flex flex-col items-center justify-center p-5 gap-4">
				{modules.map((mod) => {
					const Icon = mod.icon
					return (
						<button
							key={mod.id}
							onClick={() => onSelect(mod.id)}
							className={cn(
								'w-full max-w-[320px] cursor-pointer rounded-xl border-2 p-5',
								'text-left transition-all duration-200',
								'hover:scale-[1.02] active:scale-[0.98]',
								'bg-card shadow-sm',
								mod.bgClass
							)}
						>
							<div className="flex items-start gap-4">
								<div
									className={cn(
										'flex items-center justify-center size-12 rounded-xl shrink-0',
										'bg-muted/60'
									)}
								>
									<Icon className={cn('size-6', mod.colorClass)} />
								</div>
								<div className="min-w-0">
									<h3 className="text-[15px] font-semibold text-foreground mb-1.5">{mod.title}</h3>
									<p className="text-xs text-muted-foreground leading-relaxed">{mod.description}</p>
								</div>
							</div>
						</button>
					)
				})}
			</main>

			{/* Footer */}
			<footer className="border-t px-4 py-2.5">
				<p className="text-[10px] text-muted-foreground text-center">
					AgentRunner · 网页工具箱 v{typeof __VERSION__ !== 'undefined' ? __VERSION__ : '1.0'}
				</p>
			</footer>
		</div>
	)
}
