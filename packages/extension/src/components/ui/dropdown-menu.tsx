import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

interface DropdownItemProps {
	onClick: () => void
	icon?: ReactNode
	children: ReactNode
	disabled?: boolean
}

function DropdownItem({ onClick, icon, children, disabled }: DropdownItemProps) {
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className="flex items-center gap-2 w-full px-3 py-1.5 text-[11px] text-foreground hover:bg-muted/80 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed rounded-sm"
		>
			{icon && <span className="size-3.5 shrink-0">{icon}</span>}
			<span>{children}</span>
		</button>
	)
}

interface DropdownMenuProps {
	trigger?: ReactNode
	triggerClassName?: string
	align?: 'left' | 'right'
	children: ReactNode
}

/**
 * Lightweight dropdown menu — pure React, no external deps.
 * Features: click toggle, outside-click close, Escape key, animation.
 */
export function DropdownMenu({
	trigger,
	triggerClassName = '',
	align = 'right',
	children,
}: DropdownMenuProps) {
	const [open, setOpen] = useState(false)
	const ref = useRef<HTMLDivElement>(null)

	useEffect(() => {
		if (!open) return
		const handler = (e: MouseEvent | KeyboardEvent) => {
			if (
				e instanceof MouseEvent &&
				ref.current &&
				!ref.current.contains(e.target as Node)
			) {
				setOpen(false)
			} else if (e instanceof KeyboardEvent && e.key === 'Escape') {
				setOpen(false)
			}
		}
		document.addEventListener('mousedown', handler)
		document.addEventListener('keydown', handler)
		return () => {
			document.removeEventListener('mousedown', handler)
			document.removeEventListener('keydown', handler)
		}
	}, [open])

	return (
		<div ref={ref} className="relative inline-flex">
			<button
				type="button"
				onClick={() => setOpen(!open)}
				className={`inline-flex items-center gap-1 transition-colors cursor-pointer ${triggerClassName}`}
			>
				{trigger || (
					<>
						<span>操作</span>
						<ChevronDown className={`size-3 transition-transform ${open ? 'rotate-180' : ''}`} />
					</>
				)}
			</button>
			{open && (
				<div
					className={`absolute top-full mt-1 min-w-[130px] bg-popover border rounded-md shadow-lg z-50 py-1 origin-top animate-in fade-in slide-in-from-top-1 duration-150 ${
						align === 'right' ? 'right-0' : 'left-0'
					}`}
					onClick={() => setOpen(false)}
				>
					{children}
				</div>
			)}
		</div>
	)
}

export { DropdownItem }
