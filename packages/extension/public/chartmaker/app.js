const DEBUG = !1,
	logger = {
		log: (...e) => false,
		error: (...e) => false,
		warn: (...e) => false,
		info: (...e) => false,
	}
'undefined' != typeof ChartDataLabels &&
	(Chart.register(ChartDataLabels), logger.log('ChartDataLabels plugin registered'))
let csvData = null,
	chart = null,
	chartSegmentLabels = null,
	parsedData = {
		headers: [],
		rows: [],
		numericColumns: [],
		dateColumns: [],
		fullData: [],
		title: null,
	},
	customColors = [],
	selectedColorIndex = 0,
	useCustomColors = !1,
	dropdownCloseTimer = null,
	selectedIndex = -1,
	lastInteractionType = 'mouse'
const downloadAnimations = new Map(),
	DROPDOWN_DELAYS = { CLOSE_ON_LEAVE: 600, SUCCESS_FEEDBACK: 1500, ERROR_FEEDBACK: 2e3 },
	elements = {
		fileInput: document.getElementById('fileInput'),
		browseBtn: document.getElementById('browseBtn'),
		fileName: document.getElementById('fileName'),
		dropZone: document.getElementById('dropZone'),
		generateBtn: document.getElementById('generateBtn'),
		chartType: document.getElementById('chartType'),
		uploadSection: document.getElementById('uploadSection'),
		chartSection: document.getElementById('chartSection'),
		errorMessage: document.getElementById('errorMessage'),
		errorSpan: document.querySelector('#errorMessage span'),
		themeToggle: document.getElementById('themeToggle'),
		sampleBtn: document.getElementById('sampleBtn'),
		pasteBtn: document.getElementById('pasteBtn'),
		clearBtn: document.getElementById('clearBtn'),
		downloadPngBtn: document.getElementById('downloadPngBtn'),
		downloadDropdown: document.getElementById('downloadDropdown'),
		downloadWrapper: document.querySelector('.btn-dropdown-wrapper'),
		changeTypeBtn: document.getElementById('changeTypeBtn'),
		newChartBtn: document.getElementById('newChartBtn'),
		statPoints: document.getElementById('statPoints'),
		statDatasets: document.getElementById('statDatasets'),
		statXAxis: document.getElementById('statXAxis'),
		advancedToggle: document.getElementById('advancedToggle'),
		advancedPanel: document.getElementById('advancedPanel'),
		colorScheme: document.getElementById('colorScheme'),
		sortData: document.getElementById('sortData'),
		dataLimit: document.getElementById('dataLimit'),
		showGrid: document.getElementById('showGrid'),
		showLegend: document.getElementById('showLegend'),
		showValues: document.getElementById('showValues'),
		barStyle: document.getElementById('barStyle'),
		barOptions: document.getElementById('barOptions'),
		colorPaletteGroup: document.getElementById('colorPaletteGroup'),
		colorPalette: document.getElementById('colorPalette'),
		resetColorsBtn: document.getElementById('resetColorsBtn'),
		previewSection: document.getElementById('previewSection'),
		tableHeader: document.getElementById('tableHeader'),
		tableBody: document.getElementById('tableBody'),
		columnSection: document.getElementById('columnSection'),
		xAxisColumn: document.getElementById('xAxisColumn'),
		yAxisColumns: document.getElementById('yAxisColumns'),
		datasetLegend: document.getElementById('datasetLegend'),
		columnOptions: document.getElementById('columnOptions'),
		columnStyle: document.getElementById('columnStyle'),
		columnWidthOption: document.getElementById('columnWidthOption'),
		columnWidth: document.getElementById('columnWidth'),
		chartTypeTrigger: document.getElementById('chartTypeTrigger'),
		chartTypeDropdown: document.getElementById('chartTypeDropdown'),
		chartTypeHidden: document.getElementById('chartType'),
		abbreviateNumbers: document.getElementById('abbreviateNumbers'),
		scaleType: document.getElementById('scaleType'),
	},
	modalElements = {
		pasteModal: document.getElementById('pasteModal'),
		pasteText: document.getElementById('pasteText'),
		processPasteBtn: document.getElementById('processPasteBtn'),
		cancelPasteBtn: document.getElementById('cancelPasteBtn'),
		closePasteModal: document.getElementById('closePasteModal'),
		typeModal: document.getElementById('typeModal'),
		typeOptions: document.querySelectorAll('.type-option'),
		closeTypeModal: document.getElementById('closeTypeModal'),
	},
	defaultPalette = [
		{ main: '#3b82f6', border: '#2563eb' },
		{ main: '#FF6B6B', border: '#FF5252' },
		{ main: '#4ECDC4', border: '#45B7AA' },
		{ main: '#45B7D1', border: '#3498A8' },
		{ main: '#96CEB4', border: '#7FB285' },
		{ main: '#FFEEAD', border: '#FFD93D' },
		{ main: '#D4A5A5', border: '#B76E79' },
		{ main: '#9B59B6', border: '#8E44AD' },
		{ main: '#3498DB', border: '#2980B9' },
		{ main: '#E67E22', border: '#D35400' },
		{ main: '#2ECC71', border: '#27AE60' },
		{ main: '#1ABC9C', border: '#16A085' },
	]
function initializeTheme() {
	const e = localStorage.getItem('theme') || 'light'
	;(document.body.setAttribute('data-theme', e),
		updateThemeIcon(e),
		logger.log('Theme initialized:', e))
}
function updateThemeIcon(e) {
	elements.themeToggle.querySelector('i').className = 'dark' === e ? 'fas fa-moon' : 'fas fa-sun'
}
function initializeCustomSelect() {
	elements.chartTypeTrigger &&
		elements.chartTypeDropdown &&
		(elements.chartTypeTrigger.addEventListener('click', (e) => {
			e.stopPropagation()
			const t = 'block' === elements.chartTypeDropdown.style.display
			;(closeAllDropdownsExcept('chartTypeDropdown'),
				(elements.chartTypeDropdown.style.display = t ? 'none' : 'block'),
				setActiveDropdown('chartTypeWrapper', 'chartTypeDropdown', !t),
				isMobileDevice() &&
					(t
						? elements.chartTypeDropdown.classList.remove('show-mobile')
						: elements.chartTypeDropdown.classList.add('show-mobile')))
		}),
		document.querySelectorAll('#chartTypeDropdown .custom-select-option').forEach((e) => {
			e.addEventListener('click', () => {
				const t = e.dataset.value,
					o = e.textContent.trim(),
					a = e.querySelector('i').className
				;((elements.chartTypeHidden.value = t),
					(elements.chartTypeTrigger.innerHTML = `<i class="${a}"></i> ${o} <i class="fas fa-chevron-down" style="margin-left: auto;"></i>`),
					(elements.chartTypeDropdown.style.display = 'none'),
					elements.chartTypeDropdown.classList.remove('show-mobile'),
					setActiveDropdown('chartTypeWrapper', 'chartTypeDropdown', !1),
					elements.chartTypeHidden.dispatchEvent(new Event('change')))
			})
		}))
}
function isMobileDevice() {
	return window.innerWidth <= 768 || window.matchMedia('(max-width: 768px)').matches
}
function getMobileFontSizes() {
	return {
		axis: isMobileDevice() ? 10 : 12,
		legend: isMobileDevice() ? 10 : 12,
		title: isMobileDevice() ? 11 : 14,
		tooltip: isMobileDevice() ? 11 : 13,
		datalabels: isMobileDevice() ? 9 : 11,
	}
}
function setupDownloadDropdown() {
	const e = document.querySelector('.btn-dropdown-wrapper'),
		t = document.getElementById('downloadPngBtn'),
		o = document.getElementById('downloadDropdown')
	e && t && o
		? (e.addEventListener('mouseenter', () => {
				;(dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null)),
					openDownloadDropdown())
			}),
			t.addEventListener('click', (e) => {
				;(e.stopPropagation(),
					dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null)),
					toggleDownloadDropdown())
			}),
			e.addEventListener('mouseleave', (e) => {
				o.contains(e.relatedTarget) ||
					(dropdownCloseTimer = setTimeout(() => {
						;(closeDownloadDropdown(), (dropdownCloseTimer = null))
					}, DROPDOWN_DELAYS.CLOSE_ON_LEAVE))
			}),
			o.addEventListener('mouseenter', () => {
				dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null))
			}),
			o.addEventListener('mouseleave', () => {
				dropdownCloseTimer = setTimeout(() => {
					;(closeDownloadDropdown(), (dropdownCloseTimer = null))
				}, DROPDOWN_DELAYS.CLOSE_ON_LEAVE)
			}),
			o.addEventListener('mouseenter', () => {
				'keyboard' === lastInteractionType &&
					(clearKeyboardSelection(), (lastInteractionType = 'mouse'))
			}),
			document.querySelectorAll('.dropdown-item[data-quality]').forEach((e) => {
				;(e.addEventListener('mouseenter', () => {
					;((lastInteractionType = 'mouse'), clearKeyboardSelection())
				}),
					e.addEventListener('click', async (t) => {
						;(t.stopPropagation(), (lastInteractionType = 'mouse'), clearKeyboardSelection())
						const o = e.dataset.quality
						await downloadPNGWithQuality(o, e)
					}))
			}),
			document.querySelectorAll('.dropdown-item[data-export]').forEach((e) => {
				;(e.addEventListener('mouseenter', () => {
					;((lastInteractionType = 'mouse'), clearKeyboardSelection())
				}),
					e.addEventListener('click', async (t) => {
						;(t.stopPropagation(), (lastInteractionType = 'mouse'), clearKeyboardSelection())
						const o = e.dataset.export
						'excel' === o ? await downloadExcel(e) : 'csv' === o && (await downloadCSV(e))
					}))
			}),
			document.addEventListener('click', (e) => {
				e.target.closest('.btn-dropdown-wrapper') ||
					(dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null)),
					closeDownloadDropdown())
			}),
			document.addEventListener('keydown', handleDropdownKeyboard),
			logger.log('Download dropdown initialized'))
		: logger.error('Download dropdown elements not found')
}
function handleDropdownKeyboard(e) {
	if (!document.getElementById('downloadDropdown').classList.contains('show')) return
	const t = Array.from(
		document.querySelectorAll('.dropdown-item[data-quality], .dropdown-item[data-export]')
	)
	switch (e.key) {
		case 'ArrowDown':
			;(e.preventDefault(),
				(lastInteractionType = 'keyboard'),
				(selectedIndex = Math.min(selectedIndex + 1, t.length - 1)),
				updateKeyboardSelection(t))
			break
		case 'ArrowUp':
			;(e.preventDefault(),
				(lastInteractionType = 'keyboard'),
				(selectedIndex = Math.max(selectedIndex - 1, 0)),
				updateKeyboardSelection(t))
			break
		case 'Enter':
			;(e.preventDefault(),
				selectedIndex >= 0 &&
					t[selectedIndex] &&
					((lastInteractionType = 'keyboard'), t[selectedIndex].click()))
			break
		case 'Escape':
			;(e.preventDefault(), clearKeyboardSelection(), closeDownloadDropdown())
	}
}
function setupEventListeners() {
	;(logger.log('Setting up event listeners'),
		setupColumnSelectionHandlers(),
		elements.scaleType &&
			elements.scaleType.addEventListener('change', function () {
				if ((logger.log('Scale type changed to:', this.value), chart)) {
					const e = document.getElementById('xAxisColumn').value,
						t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map(
							(e) => e.value
						)
					e && createChart(parseInt(e), t.map(Number))
				}
			}),
		window.addEventListener(
			'resize',
			debounce(function () {
				if (chart && isMobileDevice()) {
					const e = document.getElementById('xAxisColumn').value,
						t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map(
							(e) => e.value
						)
					e && createChart(parseInt(e), t.map(Number))
				}
			}, 250)
		),
		document.getElementById('languageSearch').addEventListener('input', function (e) {
			const t = e.target.value.toLowerCase()
			document.querySelectorAll('.language-option').forEach((e) => {
				const o = e.querySelector('.language-name').textContent.toLowerCase(),
					a = e.querySelector('.language-code').textContent.toLowerCase()
				o.includes(t) || a.includes(t) ? (e.style.display = 'flex') : (e.style.display = 'none')
			})
		}),
		document.getElementById('languageToggle').addEventListener('click', function () {
			setTimeout(() => {
				const e = document.getElementById('languageSearch')
				e &&
					((e.value = ''),
					document.querySelectorAll('.language-option').forEach((e) => {
						e.style.display = 'flex'
					}))
			}, 100)
		}),
		elements.browseBtn.addEventListener('click', () => elements.fileInput.click()),
		elements.fileInput.addEventListener('change', (e) => {
			const t = e.target.files[0]
			t && handleFile(t)
		}),
		elements.dropZone.addEventListener('dragover', (e) => {
			;(e.preventDefault(), elements.dropZone.classList.add('drag-over'))
		}),
		elements.dropZone.addEventListener('dragleave', () => {
			elements.dropZone.classList.remove('drag-over')
		}),
		elements.dropZone.addEventListener('drop', (e) => {
			;(e.preventDefault(), elements.dropZone.classList.remove('drag-over'))
			const t = e.dataTransfer.files[0],
				o = t.name.split('.').pop().toLowerCase()
			!t || ('csv' !== o && 'tsv' !== o && 'txt' !== o && 'xlsx' !== o && 'xls' !== o)
				? showError('Please drop a valid CSV, TSV, or Excel file')
				: handleFile(t)
		}),
		elements.themeToggle.addEventListener('click', () => {
			const e = 'dark' === document.body.getAttribute('data-theme') ? 'light' : 'dark'
			;(document.body.setAttribute('data-theme', e),
				localStorage.setItem('theme', e),
				updateThemeIcon(e),
				chart && updateChartColors())
		}),
		elements.advancedToggle.addEventListener('click', () => {
			;(elements.advancedToggle.classList.toggle('active'),
				elements.advancedPanel.classList.toggle('hidden'))
		}),
		elements.chartType.addEventListener('change', handleChartTypeChange),
		elements.colorScheme.addEventListener('change', handleColorSchemeChange),
		elements.resetColorsBtn.addEventListener('click', resetColors),
		elements.sampleBtn.addEventListener('click', loadSampleData),
		elements.pasteBtn.addEventListener('click', openPasteModal),
		modalElements.processPasteBtn.addEventListener('click', processPasteData),
		modalElements.cancelPasteBtn.addEventListener('click', closePasteModal),
		modalElements.closePasteModal.addEventListener('click', closePasteModal),
		elements.clearBtn.addEventListener('click', clearData),
		elements.generateBtn.addEventListener('click', generateChart),
		elements.newChartBtn.addEventListener('click', newChart),
		elements.changeTypeBtn.addEventListener('click', openTypeModal),
		modalElements.typeOptions.forEach((e) => {
			e.addEventListener('click', () => {
				const t = e.dataset.type
				if (
					((elements.chartType.value = t),
					elements.chartType.dispatchEvent(new Event('change')),
					chart)
				) {
					const e = elements.xAxisColumn.value,
						t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map(
							(e) => e.value
						)
					createChart(parseInt(e), t.map(Number))
				}
				closeTypeModal()
			})
		}),
		modalElements.closeTypeModal.addEventListener('click', closeTypeModal),
		elements.downloadPngBtn.addEventListener('click', downloadPNG),
		window.addEventListener('click', (e) => {
			;(e.target === modalElements.pasteModal && closePasteModal(),
				e.target === modalElements.typeModal && closeTypeModal())
		}),
		window.addEventListener('keydown', (e) => {
			'Escape' === e.key &&
				(modalElements.pasteModal.classList.contains('hidden') || closePasteModal(),
				modalElements.typeModal.classList.contains('hidden') || closeTypeModal())
		}),
		setupDownloadDropdown(),
		elements.downloadDropdown.addEventListener('mouseenter', () => {
			'keyboard' === lastInteractionType &&
				(clearKeyboardSelection(), (lastInteractionType = 'mouse'))
		}),
		document.addEventListener('click', (e) => {
			e.target.closest('.btn-dropdown-wrapper') ||
				(dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null)),
				closeDownloadDropdown())
		}),
		document.addEventListener('click', (e) => {
			;(e.target.closest('.custom-select-wrapper') ||
				(document.querySelectorAll('.custom-select-dropdown').forEach((e) => {
					;((e.style.display = 'none'), e.classList.remove('show-mobile'))
				}),
				document.querySelectorAll('.custom-select-wrapper').forEach((e) => {
					e.classList.remove('dropdown-open')
				})),
				e.target.closest('.btn-dropdown-wrapper') ||
					(dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null)),
					closeDownloadDropdown()))
		}),
		window.addEventListener('keydown', (e) => {
			'Escape' === e.key &&
				(document.querySelectorAll('.custom-select-dropdown').forEach((e) => {
					;((e.style.display = 'none'), e.classList.remove('show-mobile'))
				}),
				document.querySelectorAll('.custom-select-wrapper').forEach((e) => {
					e.classList.remove('dropdown-open')
				}),
				modalElements.pasteModal.classList.contains('hidden') || closePasteModal(),
				modalElements.typeModal.classList.contains('hidden') || closeTypeModal(),
				elements.downloadDropdown.classList.contains('show') &&
					(dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null)),
					closeDownloadDropdown()))
		}),
		elements.columnStyle &&
			elements.columnStyle.addEventListener('change', function () {
				if (chart) {
					const e = document.getElementById('xAxisColumn').value,
						t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map(
							(e) => e.value
						)
					e && createChart(parseInt(e), t.map(Number))
				}
			}),
		elements.columnWidth &&
			elements.columnWidth.addEventListener('input', function () {
				if (chart) {
					const e = document.getElementById('xAxisColumn').value,
						t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map(
							(e) => e.value
						)
					e && createChart(parseInt(e), t.map(Number))
				}
			}))
}
function handleChartTypeChange() {
	logger.log('Chart type changed to:', elements.chartType.value)
	const e = 'bar' === elements.chartType.value || 'horizontalBar' === elements.chartType.value,
		t = ['scatter', 'bubble'].includes(elements.chartType.value)
	;['pie', 'doughnut', 'polarArea', 'radar'].includes(elements.chartType.value)
	if (
		(e
			? (elements.barOptions.classList.remove('hidden'),
				elements.columnOptions.classList.remove('hidden'),
				elements.columnWidthOption.classList.remove('hidden'))
			: t
				? (elements.barOptions.classList.add('hidden'),
					elements.columnOptions.classList.add('hidden'),
					elements.columnWidthOption.classList.add('hidden'),
					elements.chartType.value)
				: (elements.barOptions.classList.add('hidden'),
					elements.columnOptions.classList.add('hidden'),
					elements.columnWidthOption.classList.add('hidden')),
		chart)
	) {
		const e = document.getElementById('xAxisColumn').value,
			t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) => e.value)
		e && createChart(parseInt(e), t.map(Number))
	}
}
function handleColorSchemeChange() {
	if (
		(logger.log('Color scheme changed to:', elements.colorScheme.value),
		'custom' === elements.colorScheme.value
			? ((elements.colorPaletteGroup.style.display = 'block'),
				0 === customColors.length ? initializeCustomColors() : renderColorPalette(),
				(useCustomColors = !0))
			: ((elements.colorPaletteGroup.style.display = 'none'), (useCustomColors = !1)),
		chrome.storage.local.set({ lastColorScheme: elements.colorScheme.value }),
		chart)
	) {
		const e = elements.xAxisColumn.value,
			t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) => e.value)
		createChart(parseInt(e), t.map(Number))
	}
}
function initializeCustomColors() {
	;(logger.log('Initializing custom colors'),
		0 === customColors.length && (customColors = defaultPalette.map((e) => ({ ...e }))),
		(useCustomColors = !0),
		renderColorPalette())
}
function renderColorPalette() {
	if (
		(logger.log('Rendering color palette with', customColors.length, 'colors'),
		elements.colorPalette)
	) {
		if (
			((elements.colorPalette.innerHTML = ''),
			customColors.forEach((e, t) => {
				const o = document.createElement('div')
				;((o.style.position = 'relative'),
					(o.style.display = 'inline-block'),
					(o.style.margin = '0 4px 4px 0'))
				const a = document.createElement('div')
				;((a.className = 'color-swatch ' + (t === selectedColorIndex ? 'selected' : '')),
					(a.style.backgroundColor = e.main),
					(a.style.width = '32px'),
					(a.style.height = '32px'),
					(a.style.borderRadius = '6px'),
					(a.style.cursor = 'pointer'),
					(a.style.border =
						t === selectedColorIndex ? '3px solid var(--accent)' : '1px solid var(--border)'),
					(a.title = `Color ${t + 1} - Click to edit`))
				const l = document.createElement('input')
				;((l.type = 'color'),
					(l.value = e.main),
					(l.style.position = 'absolute'),
					(l.style.top = '0'),
					(l.style.left = '0'),
					(l.style.width = '100%'),
					(l.style.height = '100%'),
					(l.style.opacity = '0'),
					(l.style.cursor = 'pointer'),
					l.addEventListener('input', (e) => {
						;((customColors[t].main = e.target.value),
							(customColors[t].border = darkenColor(e.target.value, 15)),
							(a.style.backgroundColor = e.target.value))
					}),
					l.addEventListener('change', () => {
						if (((selectedColorIndex = t), saveCustomColors(), renderColorPalette(), chart)) {
							const e = elements.xAxisColumn.value,
								t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map(
									(e) => e.value
								)
							createChart(parseInt(e), t.map(Number))
						}
					}),
					o.appendChild(a),
					o.appendChild(l),
					elements.colorPalette.appendChild(o))
			}),
			customColors.length < 50)
		) {
			const e = document.createElement('div')
			;((e.style.position = 'relative'),
				(e.style.display = 'inline-block'),
				(e.style.margin = '0 4px 4px 0'))
			const t = document.createElement('div')
			;((t.className = 'color-swatch'),
				(t.style.backgroundColor = 'var(--bg-card)'),
				(t.style.border = '2px dashed var(--border)'),
				(t.style.width = '32px'),
				(t.style.height = '32px'),
				(t.style.borderRadius = '6px'),
				(t.style.display = 'flex'),
				(t.style.alignItems = 'center'),
				(t.style.justifyContent = 'center'),
				(t.style.cursor = 'pointer'),
				(t.innerHTML = '<i class="fas fa-plus" style="color: var(--text-secondary);"></i>'),
				(t.title = 'Add new color'),
				t.addEventListener('click', (e) => {
					;(e.stopPropagation(), e.preventDefault())
					const t =
						'#' +
						Math.floor(16777215 * Math.random())
							.toString(16)
							.padStart(6, '0')
					;(customColors.push({ main: t, border: darkenColor(t, 15) }),
						saveCustomColors(),
						renderColorPalette())
				}),
				e.appendChild(t),
				elements.colorPalette.appendChild(e))
		}
		'custom' === elements.colorScheme.value && (elements.colorPaletteGroup.style.display = 'block')
	} else logger.error('Color palette element not found!')
}
function saveCustomColors() {
	try {
		;(chrome.storage.local.set({
			customColors: customColors,
			lastColorScheme: elements.colorScheme.value,
		}),
			logger.log('Custom colors saved'))
	} catch (e) {
		logger.error('Failed to save custom colors:', e)
	}
}
function loadCustomColors() {
	return new Promise((e) => {
		try {
			chrome.storage.local.get(['customColors', 'lastColorScheme'], (t) => {
				;(t.lastColorScheme && (elements.colorScheme.value = t.lastColorScheme),
					t.customColors && t.customColors.length > 0
						? ((customColors = t.customColors),
							'custom' === t.lastColorScheme
								? ((useCustomColors = !0),
									(elements.colorPaletteGroup.style.display = 'block'),
									renderColorPalette())
								: ((useCustomColors = !1), (elements.colorPaletteGroup.style.display = 'none')))
						: ((customColors = defaultPalette.map((e) => ({ ...e }))),
							(useCustomColors = !1),
							(elements.colorPaletteGroup.style.display = 'none')),
					logger.log('Custom colors loaded, scheme:', t.lastColorScheme),
					e(!0))
			})
		} catch (t) {
			;(logger.error('Failed to load custom colors:', t),
				(customColors = defaultPalette.map((e) => ({ ...e }))),
				(useCustomColors = !1),
				(elements.colorPaletteGroup.style.display = 'none'),
				e(!1))
		}
	})
}
function resetColors() {
	;(logger.log('Resetting colors to default'),
		chrome.storage.local.remove(['customColors'], () => {
			if (
				((customColors = defaultPalette.map((e) => ({ ...e }))),
				(useCustomColors = !0),
				renderColorPalette(),
				chart)
			) {
				const e = elements.xAxisColumn.value,
					t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) => e.value)
				createChart(parseInt(e), t.map(Number))
			}
		}))
}
function darkenColor(e, t) {
	let o = parseInt(e.substring(1, 3), 16),
		a = parseInt(e.substring(3, 5), 16),
		l = parseInt(e.substring(5, 7), 16)
	return (
		(o = Math.max(0, Math.min(255, o - (o * t) / 100))),
		(a = Math.max(0, Math.min(255, a - (a * t) / 100))),
		(l = Math.max(0, Math.min(255, l - (l * t) / 100))),
		`#${((1 << 24) + (Math.round(o) << 16) + (Math.round(a) << 8) + Math.round(l)).toString(16).slice(1)}`
	)
}
function generateColors(e) {
	const t = [],
		o = []
	if (useCustomColors && customColors.length > 0) {
		for (let a = 0; a < e; a++) {
			const e = a % customColors.length
			;(t.push(customColors[e].main), o.push(customColors[e].border))
		}
		return { colors: t, borders: o }
	}
	switch (elements.colorScheme.value) {
		case 'vibrant':
			for (let a = 0; a < e; a++) {
				const e = a % defaultPalette.length
				;(t.push(defaultPalette[e].main), o.push(defaultPalette[e].border))
			}
			break
		case 'pastel':
			for (let a = 0; a < e; a++) {
				const l = ((360 * a) / e) % 360
				;(t.push(`hsl(${l}, 70%, 80%)`), o.push(`hsl(${l}, 70%, 65%)`))
			}
			break
		case 'monochrome':
			for (let a = 0; a < e; a++) {
				const l = 40 + (40 * a) / e
				;(t.push(`hsl(210, 30%, ${l}%)`), o.push(`hsl(210, 40%, ${l - 10}%)`))
			}
			break
		default:
			for (let a = 0; a < e; a++) {
				const e = a % defaultPalette.length
				;(t.push(defaultPalette[e].main), o.push(defaultPalette[e].border))
			}
	}
	return { colors: t, borders: o }
}
function handleFile(e) {
	const t = e.name,
		o = t.split('.').pop().toLowerCase()
	logger.log('Handling file:', t, 'Extension:', o)
	let a = 'fa-file-csv'
	if (
		(('tsv' !== o && 'txt' !== o) || (a = 'fa-file-alt'),
		('xlsx' !== o && 'xls' !== o) || (a = 'fa-file-excel'),
		(elements.fileName.innerHTML = `<i class="fas ${a}"></i> ${t}`),
		'csv' === o || 'tsv' === o || 'txt' === o)
	) {
		logger.log('Processing as text file')
		const t = new FileReader()
		;((t.onload = (e) => {
			;(logger.log('File loaded, content length:', e.target.result.length),
				logger.log('First 100 chars:', e.target.result.substring(0, 100)))
			try {
				const t = parseDelimitedFile(e.target.result)
				;(logger.log('Parsed result:', t), updateAppWithParsedData(t), hideError())
			} catch (e) {
				;(console.error('Parse error:', e),
					showError('Error parsing file: ' + e.message),
					(elements.generateBtn.disabled = !0))
			}
		}),
			(t.onerror = (e) => {
				;(console.error('FileReader error:', e), showError('Error reading file'))
			}),
			t.readAsText(e))
	} else
		'xlsx' === o || 'xls' === o
			? (logger.log('Processing as Excel file'),
				parseExcelFile(e)
					.then((e) => {
						logger.log('Excel parsed to CSV, length:', e.length)
						;(updateAppWithParsedData(parseDelimitedFile(e)), hideError())
					})
					.catch((e) => {
						;(console.error('Excel parse error:', e),
							showError('Error parsing Excel: ' + e.message),
							(elements.generateBtn.disabled = !0))
					}))
			: showError('Unsupported file format. Please use CSV, TSV, or Excel files.')
}
function isValidDate(e) {
	if (!e || '' === e.trim()) return !1
	const t = new Date(e)
	if (isNaN(t.getTime())) return !1
	return [
		/^\d{4}-\d{2}-\d{2}$/,
		/^\d{2}-\d{2}-\d{4}$/,
		/^\d{2}\/\d{2}\/\d{4}$/,
		/^\d{4}\/\d{2}\/\d{2}$/,
	].some((t) => t.test(e))
}
function displayPreview(e, t) {
	;((elements.tableHeader.innerHTML = e.map((e) => `<th>${e}</th>`).join('')),
		(elements.tableBody.innerHTML = t
			.map((e) => `<tr>${e.map((e) => `<td>${e}</td>`).join('')}</tr>`)
			.join('')))
}
function loadSampleData() {
	handleFile(
		new File(
			[
				'Date,Downloads,Uninstalls,Revenue\n2026-02-27,3876,310,125\n2026-02-26,1265,105,118\n2026-02-25,3245,75,1112\n2026-02-24,3823,50,1001\n2026-02-23,6420,1940,3125\n2026-02-22,1231,64,102\n2026-02-21,617,300,98\n2026-02-20,841,120,95',
			],
			'sampleChartMakerProFile.csv',
			{ type: 'text/csv' }
		)
	)
}
function openPasteModal() {
	;(modalElements.pasteModal.classList.remove('hidden'), (modalElements.pasteText.value = ''))
}
function closePasteModal() {
	modalElements.pasteModal.classList.add('hidden')
}
function processPasteData() {
	const e = modalElements.pasteText.value.trim()
	if (e)
		try {
			;(updateAppWithParsedData(parseDelimitedFile(e)), closePasteModal(), hideError())
		} catch (e) {
			;(console.error('Paste error:', e),
				showError('Invalid data format. Please check your delimiter (comma, tab, semicolon, etc.)'))
		}
}
function clearData() {
	;((elements.fileInput.value = ''),
		(elements.fileName.innerHTML = ''),
		(elements.generateBtn.disabled = !0),
		elements.previewSection.classList.add('hidden'),
		elements.columnSection.classList.add('hidden'),
		(parsedData = {
			headers: [],
			rows: [],
			numericColumns: [],
			dateColumns: [],
			fullData: [],
			title: null,
		}),
		hideError())
}
function generateChart() {
	if ((hideError(), !parsedData.rows.length)) return
	const e = document.getElementById('xAxisColumn').value,
		t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) => e.value)
	if (e && 0 !== t.length) {
		if (['scatter', 'bubble'].includes(elements.chartType.value)) {
			if (t.length < 2)
				return void showError(
					'Scatter and Bubble charts need at least 2 Y-axis columns (X and Y values)'
				)
			'bubble' === elements.chartType.value &&
				t.length < 3 &&
				console.warn('Bubble chart works best with 3 Y-axis columns (X, Y, Size)')
		}
		;(createChart(parseInt(e), t.map(Number)),
			(elements.uploadSection.style.display = 'none'),
			elements.chartSection.classList.remove('hidden'),
			(elements.statXAxis.textContent = parsedData.headers[parseInt(e)]),
			(elements.statDatasets.textContent = t.length))
	} else showError('Please select X-axis and at least one Y-axis column')
}
function createChart(e, t) {
	const o = document.getElementById('chart').getContext('2d')
	let a = applyTransformations(parsedData.fullData || parsedData.rows)
	parsedData.dateColumns[e] &&
		'none' === elements.sortData.value &&
		a.sort((t, o) => new Date(t[e]) - new Date(o[e]))
	let l = a.map((t) => t[e])
	const n = elements.scaleType?.value || 'linear'
	logger.log('Scale type selected:', n)
	const s = ['pie', 'doughnut', 'polarArea', 'radar'].includes(elements.chartType.value),
		r = 'scatter' === elements.chartType.value,
		c = 'bubble' === elements.chartType.value,
		i = r || c,
		d = 'bar' === elements.chartType.value || 'horizontalBar' === elements.chartType.value,
		m = []
	t.forEach((e) => {
		const t = a.map((t) => {
				const o = parseFloat(t[e])
				return isNaN(o) ? 0 : o
			}),
			o = Math.min(...t),
			l = Math.max(...t)
		m.push({ min: o, max: l, values: t })
	})
	let u = []
	d &&
		'percentage' === elements.columnStyle?.value &&
		((u = a.map((e, o) =>
			t.reduce((e, t) => {
				const l = parseFloat(a[o][t])
				return e + (isNaN(l) ? 0 : l)
			}, 0)
		)),
		logger.log('Percentage totals calculated:', u))
	let p = Math.min(...m.map((e) => e.min)),
		g = Math.max(...m.map((e) => e.max))
	const h = g - p,
		y = 0.1 * h
	let b, f
	0 === h ? ((b = 0.9 * p), (f = 1.1 * g)) : ((b = p - y), (f = g + y))
	d && elements.columnStyle && elements.columnStyle.value
	const w = [],
		{ colors: v, borders: x } = generateColors(
			s && 'radar' !== elements.chartType.value ? a.length : i ? 1 : t.length
		)
	if (i) {
		if ((logger.log('Creating scatter/bubble chart with', t.length, 'datasets'), t.length < 2))
			return void showError(
				'Scatter and Bubble charts need at least 2 Y-axis columns (X and Y values)'
			)
		const e = a.map((e) => {
				const o = parseFloat(e[t[0]])
				return isNaN(o) ? 0 : o
			}),
			o = a.map((e) => {
				const o = parseFloat(e[t[1]])
				return isNaN(o) ? 0 : o
			})
		if (r) {
			const l = a.map((t, a) => ({ x: e[a], y: o[a] }))
			w.push({
				label: `${parsedData.headers[t[0]]} vs ${parsedData.headers[t[1]]}`,
				data: l,
				backgroundColor: v[0],
				borderColor: x[0],
				borderWidth: 2,
				pointRadius: isMobileDevice() ? 5 : 6,
				pointHoverRadius: isMobileDevice() ? 8 : 10,
				pointBackgroundColor: v[0],
				pointBorderColor: 'white',
				pointBorderWidth: isMobileDevice() ? 1 : 2,
			})
		}
		if (c) {
			const l =
					t.length >= 3
						? a.map((e) => {
								const o = parseFloat(e[t[2]])
								return isNaN(o) ? 10 : Math.max(5, Math.min(30, Math.abs(o) / 100))
							})
						: a.map(() => 10),
				n = Math.min(...l),
				s = Math.max(...l) - n,
				r = a.map((a, r) => {
					let c = l[r]
					return (
						(c = s > 0 && t.length >= 3 ? 8 + ((c - n) / s) * 22 : 12),
						{ x: e[r], y: o[r], r: Math.max(5, Math.min(30, c)) }
					)
				})
			w.push({
				label:
					`${parsedData.headers[t[0]]} vs ${parsedData.headers[t[1]]}` +
					(t.length >= 3 ? ` (size: ${parsedData.headers[t[2]]})` : ''),
				data: r,
				backgroundColor: v[0] + '80',
				borderColor: x[0],
				borderWidth: 2,
				pointBackgroundColor: v[0] + '80',
				pointBorderColor: x[0],
				pointBorderWidth: 2,
				pointRadius: function (e) {
					const t = e.raw
					return t ? t.r : 8
				},
				pointHoverRadius: function (e) {
					const t = e.raw
					return t ? t.r + 2 : 10
				},
			})
		}
		l = a.map((e, t) => `Point ${t + 1}`)
	} else if (s)
		if (
			(logger.log('Creating circular chart with', t.length, 'datasets'),
			'radar' === elements.chartType.value)
		)
			t.forEach((e, t) => {
				const o = a.map((t) => {
					const o = parseFloat(t[e])
					return isNaN(o) ? 0 : o
				})
				w.push({
					label: parsedData.headers[e],
					data: o,
					backgroundColor: v[t] + ('radar' === elements.chartType.value ? '40' : ''),
					borderColor: x[t],
					borderWidth: 2,
					pointBackgroundColor: x[t],
					pointBorderColor: 'white',
					pointRadius: isMobileDevice() ? 3 : 4,
					fill: !0,
				})
			})
		else {
			const e = t.map((e) =>
					a.reduce((t, o) => {
						const a = parseFloat(o[e])
						return t + (isNaN(a) ? 0 : a)
					}, 0)
				),
				o = t.map((e) => parsedData.headers[e]),
				n = {
					label: 'Values',
					data: e,
					backgroundColor: v.slice(0, t.length),
					borderColor: x.slice(0, t.length),
					borderWidth: 2,
				}
			;(w.push(n), (l = o))
		}
	else
		t.forEach((e, o) => {
			const l = a.map((t) => {
				const o = parseFloat(t[e])
				return isNaN(o) ? 0 : o
			})
			let s = l
			d &&
				'percentage' === elements.columnStyle?.value &&
				((s = l.map((e, t) => {
					const o = u[t]
					return o > 0 ? (e / o) * 100 : 0
				})),
				logger.log(`Dataset ${o} transformed to percentages:`, s))
			const r = {
				label: parsedData.headers[e],
				data: s,
				backgroundColor: v[o],
				borderColor: x[o],
				borderWidth: 2,
				tension: 0.3,
				pointRadius: isMobileDevice() ? 3 : 4,
				pointHoverRadius: isMobileDevice() ? 5 : 6,
				pointBackgroundColor: x[o],
				pointBorderColor: 'white',
				pointBorderWidth: isMobileDevice() ? 1 : 2,
			}
			if (d) {
				const e = elements.columnStyle ? elements.columnStyle.value : 'grouped'
				'stacked' === e
					? (r.stack = 'stack0')
					: 'percentage' === e && ((r.stack = 'stack0'), (r.backgroundColor = v[o]))
			}
			;('dual-axis' === n &&
				2 === t.length &&
				((r.xAxisID = 'x'), (r.yAxisID = 0 === o ? 'y-axis-left' : 'y-axis-right')),
				'area' === elements.chartType.value &&
					((r.fill = 'origin'), (r.backgroundColor = v[o] + '40')),
				w.push(r))
		})
	chart && chart.destroy()
	let C = elements.chartType.value
	'horizontalBar' === elements.chartType.value
		? (C = 'bar')
		: 'area' === elements.chartType.value
			? (C = 'line')
			: i && (C = 'scatter')
	const D = getMobileFontSizes()
	let E = {}
	if (s || i)
		i &&
			(E = {
				x: {
					type: 'linear',
					position: 'bottom',
					beginAtZero: !0,
					grid: {
						color: elements.showGrid.checked
							? getComputedStyle(document.body).getPropertyValue('--border')
							: 'transparent',
					},
					ticks: {
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.axis },
						maxTicksLimit: isMobileDevice() ? 5 : 8,
						callback: function (e) {
							return elements.abbreviateNumbers?.checked
								? formatNumber(e, { full: !1, decimals: 1 })
								: e.toLocaleString('en-US')
						},
					},
					title: {
						display: !0,
						text: parsedData.headers[t[0]],
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.title, weight: 'bold' },
					},
				},
				y: {
					type: 'linear',
					position: 'left',
					beginAtZero: !0,
					grid: {
						color: elements.showGrid.checked
							? getComputedStyle(document.body).getPropertyValue('--border')
							: 'transparent',
					},
					ticks: {
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.axis },
						maxTicksLimit: isMobileDevice() ? 5 : 8,
						callback: function (e) {
							return elements.abbreviateNumbers?.checked
								? formatNumber(e, { full: !1, decimals: 1 })
								: e.toLocaleString('en-US')
						},
					},
					title: {
						display: !0,
						text: parsedData.headers[t[1]],
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.title, weight: 'bold' },
					},
				},
			})
	else if (
		('dual-axis' === n && 2 === t.length
			? ((E['y-axis-left'] = {
					type: 'linear',
					position: 'left',
					beginAtZero: !0,
					min: Math.max(0, 0.9 * m[0].min),
					max: 1.1 * m[0].max,
					stacked:
						d &&
						('stacked' === elements.columnStyle?.value ||
							'percentage' === elements.columnStyle?.value),
					display: !0,
					grid: {
						color: elements.showGrid.checked
							? getComputedStyle(document.body).getPropertyValue('--border')
							: 'transparent',
						drawOnChartArea: !0,
					},
					ticks: {
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.axis },
						maxTicksLimit: isMobileDevice() ? 5 : 8,
						callback: function (e) {
							return elements.abbreviateNumbers?.checked
								? formatNumber(e, { full: !1, decimals: 1 })
								: e.toLocaleString('en-US')
						},
					},
					title: {
						display: !0,
						text: parsedData.headers[t[0]],
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.title, weight: 'bold' },
					},
				}),
				(E['y-axis-right'] = {
					type: 'linear',
					position: 'right',
					beginAtZero: !0,
					min: Math.max(0, 0.9 * m[1].min),
					max: 1.1 * m[1].max,
					stacked:
						d &&
						('stacked' === elements.columnStyle?.value ||
							'percentage' === elements.columnStyle?.value),
					display: !0,
					grid: {
						drawOnChartArea: !1,
						color: elements.showGrid.checked
							? getComputedStyle(document.body).getPropertyValue('--border')
							: 'transparent',
					},
					ticks: {
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.axis },
						maxTicksLimit: isMobileDevice() ? 5 : 8,
						callback: function (e) {
							return elements.abbreviateNumbers?.checked
								? formatNumber(e, { full: !1, decimals: 1 })
								: e.toLocaleString('en-US')
						},
					},
					title: {
						display: !0,
						text: parsedData.headers[t[1]],
						color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
						font: { size: D.title, weight: 'bold' },
					},
				}))
			: (E = {
					y: {
						type: 'logarithmic' === n ? 'logarithmic' : 'linear',
						beginAtZero: 'logarithmic' !== n,
						min:
							'logarithmic' === n ? 0.1 : d && 'percentage' === elements.columnStyle?.value ? 0 : b,
						max:
							'percentage' === n || (d && 'percentage' === elements.columnStyle?.value) ? 100 : f,
						stacked:
							d &&
							('stacked' === elements.columnStyle?.value ||
								'percentage' === elements.columnStyle?.value),
						display: !0,
						grid: {
							color: elements.showGrid.checked
								? getComputedStyle(document.body).getPropertyValue('--border')
								: 'transparent',
						},
						ticks: {
							color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
							font: { size: D.axis },
							maxTicksLimit: isMobileDevice() ? 5 : 8,
							callback: function (e) {
								return 'percentage' === n || (d && 'percentage' === elements.columnStyle?.value)
									? e + '%'
									: elements.abbreviateNumbers?.checked
										? formatNumber(e, { full: !1, decimals: 1 })
										: e.toLocaleString('en-US')
							},
						},
						title: {
							display: !0,
							text:
								(d && 'percentage' === elements.columnStyle?.value) || 'percentage' === n
									? 'Percentage (%)'
									: t.map((e) => parsedData.headers[e]).join(', '),
							font: { size: D.title, weight: 'bold' },
						},
					},
					x: {
						display: !0,
						stacked:
							d &&
							('stacked' === elements.columnStyle?.value ||
								'percentage' === elements.columnStyle?.value),
						grid: {
							color: elements.showGrid.checked
								? getComputedStyle(document.body).getPropertyValue('--border')
								: 'transparent',
						},
						ticks: {
							color: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
							font: { size: D.axis },
							maxRotation: isMobileDevice() ? 90 : 45,
							minRotation: isMobileDevice() ? 45 : 0,
							maxTicksLimit: isMobileDevice() ? 8 : 15,
							autoSkip: !0,
							autoSkipPadding: isMobileDevice() ? 15 : 10,
						},
						title: {
							display: !0,
							text: parsedData.headers[e],
							font: { size: D.title, weight: 'bold' },
						},
					},
				}),
		'horizontalBar' === elements.chartType.value && 'dual-axis' !== n)
	) {
		const e = E.y,
			t = E.x
		;((E.x = e),
			(E.y = t),
			isMobileDevice() && ((E.x.ticks.maxTicksLimit = 6), (E.y.ticks.maxTicksLimit = 8)))
	}
	const S = {
		type: C,
		data: { labels: l, datasets: w },
		options: {
			responsive: !0,
			maintainAspectRatio: !0,
			aspectRatio: isMobileDevice() ? 1.2 : 2,
			indexAxis: 'horizontalBar' === elements.chartType.value ? 'y' : 'x',
			animation: { duration: isMobileDevice() ? 500 : 1e3 },
			layout: {
				padding: {
					top: isMobileDevice() ? 5 : 10,
					bottom: isMobileDevice() ? 5 : 10,
					left: isMobileDevice() ? 5 : 10,
					right: isMobileDevice() ? 5 : 10,
				},
			},
			scales: E,
			elements: c ? { point: { backgroundColor: v[0] + '80' } } : {},
			barPercentage: d ? parseFloat(elements.columnWidth?.value || 0.7) : void 0,
			categoryPercentage: d ? 0.8 : void 0,
			plugins: {
				legend: {
					display: elements.showLegend.checked,
					position: (isMobileDevice(), 'bottom'),
					align: 'center',
					labels: {
						color: getComputedStyle(document.body).getPropertyValue('--text-primary'),
						font: { size: D.legend },
						boxWidth: isMobileDevice() ? 12 : 15,
						padding: isMobileDevice() ? 8 : 10,
						usePointStyle: !0,
						pointStyle: 'circle',
					},
				},
				tooltip: {
					mode: i ? 'nearest' : 'index',
					intersect: !!i,
					backgroundColor: getComputedStyle(document.body).getPropertyValue('--bg-card'),
					titleColor: getComputedStyle(document.body).getPropertyValue('--text-primary'),
					titleFont: { size: D.tooltip, weight: 'bold' },
					bodyColor: getComputedStyle(document.body).getPropertyValue('--text-secondary'),
					bodyFont: { size: D.tooltip },
					borderColor: getComputedStyle(document.body).getPropertyValue('--border'),
					borderWidth: 1,
					padding: isMobileDevice() ? 6 : 8,
					callbacks: {
						label: function (e) {
							if (s && 'radar' !== elements.chartType.value) {
								const t = e.label || '',
									o = e.raw || 0,
									a = ((o / e.dataset.data.reduce((e, t) => e + t, 0)) * 100).toFixed(1)
								return `${t}: ${formatNumber(o, { full: !0 })} (${a}%)`
							}
							if (i) {
								const t = e.raw
								let o = `X: ${formatNumber(t.x, { full: !0 })}, Y: ${formatNumber(t.y, { full: !0 })}`
								return (c && t.r && (o += `, Size: ${formatNumber(t.r, { full: !0 })}px`), o)
							}
							return e.dataset.label + ': ' + formatNumber(e.raw, { full: !0 })
						},
					},
				},
				datalabels:
					!elements.showValues.checked || s || i
						? { display: !1 }
						: {
								display: !0,
								color: 'white',
								backgroundColor: 'rgba(0, 0, 0, 0.6)',
								borderRadius: 4,
								padding: isMobileDevice()
									? { top: 2, bottom: 2, left: 4, right: 4 }
									: { top: 4, bottom: 4, left: 6, right: 6 },
								font: { weight: 'bold', size: D.datalabels },
								formatter: (e) =>
									elements.abbreviateNumbers?.checked
										? formatNumber(e, { full: !1, decimals: 1 })
										: e.toLocaleString('en-US'),
								anchor: 'end',
								align: 'top',
								offset: isMobileDevice() ? 2 : 4,
							},
			},
		},
	}
	if (
		(['pie', 'doughnut'].includes(elements.chartType.value) &&
			((S.options.cutout = 'doughnut' === elements.chartType.value ? '50%' : 0),
			(S.options.plugins.legend.position = (isMobileDevice(), 'bottom')),
			(S.options.plugins.legend.labels.boxWidth = isMobileDevice() ? 10 : 15),
			(S.options.aspectRatio = isMobileDevice() ? 1.2 : 1.5)),
		'polarArea' === elements.chartType.value &&
			(S.options.aspectRatio = isMobileDevice() ? 1.1 : 1.3),
		'radar' === elements.chartType.value &&
			((S.options.aspectRatio = isMobileDevice() ? 1 : 1.2),
			S.options.scales &&
				S.options.scales.r &&
				((S.options.scales.r.pointLabels = { font: { size: D.axis } }),
				(S.options.scales.r.ticks = {
					font: { size: D.axis - 1 },
					maxTicksLimit: isMobileDevice() ? 4 : 6,
					callback: function (e) {
						return elements.abbreviateNumbers?.checked
							? formatNumber(e, { full: !1, decimals: 1 })
							: e
					},
				}))),
		logger.log('Final chart config:', S),
		(chart = new Chart(o, S)),
		elements.showLegend.checked)
	)
		if (s && 'radar' !== elements.chartType.value) {
			updateDatasetLegend([
				{
					label: 'Values',
					borderColor: x.slice(0, t.length),
					backgroundColor: v.slice(0, t.length),
				},
			])
		} else updateDatasetLegend(w)
	else
		elements.datasetLegend &&
			((elements.datasetLegend.style.display = 'none'), (elements.datasetLegend.innerHTML = ''))
	;((elements.statPoints.textContent = a.length),
		i
			? ((elements.statXAxis.textContent = `X: ${parsedData.headers[t[0]]} | Y: ${parsedData.headers[t[1]]}`),
				c &&
					t.length >= 3 &&
					(elements.statXAxis.textContent += ` | Size: ${parsedData.headers[t[2]]}`),
				(elements.statDatasets.textContent = '1 dataset'))
			: ((elements.statXAxis.textContent = parsedData.headers[parseInt(e)]),
				(elements.statDatasets.textContent = t.length)),
		isMobileDevice() &&
			setTimeout(() => {
				chart && (chart.resize(), chart.update())
			}, 100))
}
function applyTransformations(e) {
	if (!e || !e.length) return e
	let t = [...e]
	if ('none' !== elements.sortData.value) {
		const e = document.getElementById('xAxisColumn'),
			o = parseInt(e.value)
		switch (elements.sortData.value) {
			case 'asc':
				t.sort((e, t) => {
					const o = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) =>
						parseInt(e.value)
					)
					if (0 === o.length) return 0
					return (parseFloat(e[o[0]]) || 0) - (parseFloat(t[o[0]]) || 0)
				})
				break
			case 'desc':
				t.sort((e, t) => {
					const o = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) =>
						parseInt(e.value)
					)
					if (0 === o.length) return 0
					const a = parseFloat(e[o[0]]) || 0
					return (parseFloat(t[o[0]]) || 0) - a
				})
				break
			case 'label-asc':
				t.sort((e, t) => {
					const a = String(e[o] || '').toLowerCase(),
						l = String(t[o] || '').toLowerCase()
					return a.localeCompare(l)
				})
				break
			case 'label-desc':
				t.sort((e, t) => {
					const a = String(e[o] || '').toLowerCase()
					return String(t[o] || '')
						.toLowerCase()
						.localeCompare(a)
				})
		}
	}
	const o = parseInt(elements.dataLimit.value)
	return (o > 0 && o < t.length && (t = t.slice(0, o)), t)
}
function formatNumber(e, t = {}) {
	const { full: o = !1, decimals: a = 3 } = t,
		l = e < 0,
		n = Math.abs(e)
	return o
		? (l ? '-' : '') +
				n.toLocaleString('en-US', { maximumFractionDigits: a, minimumFractionDigits: a })
		: n >= 1e9
			? (l ? '-' : '') + (n / 1e9).toFixed(a) + 'B'
			: n >= 1e6
				? (l ? '-' : '') + (n / 1e6).toFixed(a) + 'M'
				: n >= 1e3
					? (l ? '-' : '') + (n / 1e3).toFixed(a) + 'K'
					: (l ? '-' : '') + n.toFixed(a)
}
function calculateStepSize(e, t) {
	let o = (t - e) / 5
	const a = Math.pow(10, Math.floor(Math.log10(o))),
		l = o / a
	return ((o = l < 1.5 ? a : l < 3 ? 2 * a : l < 7 ? 5 * a : 10 * a), o)
}
function updateDatasetLegend(e) {
	elements.datasetLegend &&
		(elements.datasetLegend.innerHTML = e
			.map(
				(e) =>
					`\n            <div class="legend-item">\n                <div class="legend-color" style="background: ${Array.isArray(e.borderColor) ? e.borderColor[0] : e.borderColor}"></div>\n                <span>${e.label}</span>\n            </div>\n        `
			)
			.join(''))
}
function debounce(e, t) {
	let o
	return function (...a) {
		;(clearTimeout(o),
			(o = setTimeout(() => {
				;(clearTimeout(o), e(...a))
			}, t)))
	}
}
function validateNumericData(e, t) {
	const o = e.filter((e) => isNaN(parseFloat(e[t])))
	return (
		o.length > 0 && console.warn(`${o.length} rows have non-numeric values in column ${t}`),
		0 === o.length
	)
}
function updateChartColors() {
	chart &&
		((chart.options.plugins.legend.labels.color = getComputedStyle(document.body).getPropertyValue(
			'--text-primary'
		)),
		chart.options.scales &&
			(chart.options.scales.y &&
				((chart.options.scales.y.grid.color = elements.showGrid.checked
					? getComputedStyle(document.body).getPropertyValue('--border')
					: 'transparent'),
				(chart.options.scales.y.ticks.color = getComputedStyle(document.body).getPropertyValue(
					'--text-secondary'
				)),
				(chart.options.scales.y.title.color = getComputedStyle(document.body).getPropertyValue(
					'--text-secondary'
				))),
			chart.options.scales.x &&
				((chart.options.scales.x.grid.color = elements.showGrid.checked
					? getComputedStyle(document.body).getPropertyValue('--border')
					: 'transparent'),
				(chart.options.scales.x.ticks.color = getComputedStyle(document.body).getPropertyValue(
					'--text-secondary'
				)),
				(chart.options.scales.x.title.color = getComputedStyle(document.body).getPropertyValue(
					'--text-secondary'
				))),
			chart.options.scales.r &&
				((chart.options.scales.r.grid.color = elements.showGrid.checked
					? getComputedStyle(document.body).getPropertyValue('--border')
					: 'transparent'),
				(chart.options.scales.r.ticks.color = getComputedStyle(document.body).getPropertyValue(
					'--text-secondary'
				)),
				(chart.options.scales.r.pointLabels.color = getComputedStyle(
					document.body
				).getPropertyValue('--text-secondary')))),
		(chart.options.plugins.tooltip.backgroundColor = getComputedStyle(
			document.body
		).getPropertyValue('--bg-card')),
		(chart.options.plugins.tooltip.titleColor = getComputedStyle(document.body).getPropertyValue(
			'--text-primary'
		)),
		(chart.options.plugins.tooltip.bodyColor = getComputedStyle(document.body).getPropertyValue(
			'--text-secondary'
		)),
		(chart.options.plugins.tooltip.borderColor = getComputedStyle(document.body).getPropertyValue(
			'--border'
		)),
		chart.update())
}
function openTypeModal() {
	modalElements.typeModal.classList.remove('hidden')
}
function closeTypeModal() {
	modalElements.typeModal.classList.add('hidden')
}
function newChart() {
	;((elements.uploadSection.style.display = 'grid'),
		elements.chartSection.classList.add('hidden'),
		chart && (chart.destroy(), (chart = null)))
}
function toggleDownloadDropdown() {
	document.getElementById('downloadDropdown').classList.contains('show')
		? closeDownloadDropdown()
		: openDownloadDropdown()
}
function initializeSortDataSelect() {
	const e = document.getElementById('sortDataTrigger'),
		t = document.getElementById('sortDataDropdown'),
		o = document.getElementById('sortData')
	document.getElementById('sortDataWrapper')
	if (!e || !t) return void logger.error('Sort Data dropdown elements not found')
	;(updateSortDataTrigger(o.value || 'none'),
		e.addEventListener('click', (e) => {
			e.stopPropagation()
			const o = 'block' === t.style.display
			;(closeAllDropdownsExcept('sortDataDropdown'),
				(t.style.display = o ? 'none' : 'block'),
				setActiveDropdown('sortDataWrapper', 'sortDataDropdown', !o),
				isMobileDevice() &&
					(o ? t.classList.remove('show-mobile') : t.classList.add('show-mobile')))
		}),
		document.querySelectorAll('#sortDataDropdown .custom-select-option').forEach((e) => {
			e.addEventListener('click', () => {
				const a = e.dataset.value
				;((o.value = a),
					updateSortDataTrigger(a),
					(t.style.display = 'none'),
					t.classList.remove('show-mobile'),
					setActiveDropdown('sortDataWrapper', 'sortDataDropdown', !1),
					o.dispatchEvent(new Event('change')))
			})
		}))
}
function updateSortDataTrigger(e) {
	const o = document.getElementById('sortDataTrigger'),
		a =
			{
				none: 'fa-ban',
				asc: 'fa-sort-amount-down-alt',
				desc: 'fa-sort-amount-up-alt',
				'label-asc': 'fa-sort-alpha-down',
				'label-desc': 'fa-sort-alpha-up-alt',
			}[e] || 'fa-ban',
		l = t(
			{
				none: 'sortOptions.none',
				asc: 'sortOptions.asc',
				desc: 'sortOptions.desc',
				'label-asc': 'sortOptions.labelAsc',
				'label-desc': 'sortOptions.labelDesc',
			}[e] || 'sortOptions.none'
		)
	o.innerHTML = `\n        <i class="fas ${a}"></i> ${l}\n        <i class="fas fa-chevron-down" style="margin-left: auto;"></i>\n    `
}
function initializeScaleTypeSelect() {
	const e = document.getElementById('scaleTypeTrigger'),
		t = document.getElementById('scaleTypeDropdown'),
		o = document.getElementById('scaleType')
	document.getElementById('scaleTypeWrapper')
	if (!e || !t) return void logger.error('Scale Type dropdown elements not found')
	;(updateScaleTypeTrigger(o.value || 'linear'),
		e.addEventListener('click', (e) => {
			e.stopPropagation()
			const o = 'block' === t.style.display
			;(closeAllDropdownsExcept('scaleTypeDropdown'),
				(t.style.display = o ? 'none' : 'block'),
				setActiveDropdown('scaleTypeWrapper', 'scaleTypeDropdown', !o),
				isMobileDevice() &&
					(o ? t.classList.remove('show-mobile') : t.classList.add('show-mobile')))
		}),
		document.querySelectorAll('#scaleTypeDropdown .custom-select-option').forEach((e) => {
			e.addEventListener('click', () => {
				const a = e.dataset.value
				;((o.value = a),
					updateScaleTypeTrigger(a),
					(t.style.display = 'none'),
					t.classList.remove('show-mobile'),
					setActiveDropdown('scaleTypeWrapper', 'scaleTypeDropdown', !1),
					o.dispatchEvent(new Event('change')))
			})
		}))
}
function updateScaleTypeTrigger(e) {
	const o = document.getElementById('scaleTypeTrigger'),
		a =
			{
				linear: 'fa-chart-line',
				'dual-axis': 'fa-columns',
				logarithmic: 'fa-chart-line',
				percentage: 'fa-percent',
			}[e] || 'fa-chart-line',
		l = t(
			{
				linear: 'scaleOptions.linear',
				'dual-axis': 'scaleOptions.dualAxis',
				logarithmic: 'scaleOptions.logarithmic',
				percentage: 'scaleOptions.percentage',
			}[e] || 'scaleOptions.linear'
		)
	o.innerHTML = `\n        <i class="fas ${a}"></i> ${l}\n        <i class="fas fa-chevron-down" style="margin-left: auto;"></i>\n    `
}
function closeAllDropdownsExcept(e) {
	;[
		{ wrapper: 'chartTypeWrapper', dropdown: 'chartTypeDropdown' },
		{ wrapper: 'xAxisWrapper', dropdown: 'xAxisDropdown' },
		{ wrapper: 'sortDataWrapper', dropdown: 'sortDataDropdown' },
		{ wrapper: 'scaleTypeWrapper', dropdown: 'scaleTypeDropdown' },
	].forEach((t) => {
		if (t.dropdown !== e) {
			const e = document.getElementById(t.dropdown),
				o = document.getElementById(t.wrapper)
			;(e && ((e.style.display = 'none'), e.classList.remove('show-mobile')),
				o && o.classList.remove('dropdown-open'))
		}
	})
}
function setActiveDropdown(e, t, o) {
	const a = document.getElementById(e)
	document.getElementById(t)
	a && (o ? a.classList.add('dropdown-open') : a.classList.remove('dropdown-open'))
}
async function downloadPNGWithQuality(e, t) {
	if (!chart) return
	downloadAnimations.has(t) && clearTimeout(downloadAnimations.get(t))
	const o = {
			compressed: { scale: 2, quality: 0.7, name: 'Compressed' },
			standard: { scale: 3, quality: 0.92, name: 'Standard' },
			high: { scale: 4, quality: 1, name: 'High-Quality' },
			ultra: { scale: 6, quality: 1, name: 'Ultra-HD' },
		}[e],
		a = t.querySelector('i:first-child'),
		l = a.className,
		n = a.style.color
	;(t.classList.add('downloading'), (a.className = 'fas fa-spinner'), (a.style.color = ''))
	let s = !1
	try {
		const e = elements.xAxisColumn.value,
			t = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) => e.value),
			a = window.devicePixelRatio
		;(Object.defineProperty(window, 'devicePixelRatio', { get: () => o.scale, configurable: !0 }),
			createChart(parseInt(e), t.map(Number)),
			await new Promise((e) => setTimeout(e, 200)))
		const l = document.getElementById('chart'),
			n = l.toDataURL('image/png', o.quality),
			r = document.createElement('a')
		;((r.download = `ChartMaker-Pro-${o.name.toLowerCase()}-${Date.now()}.png`),
			(r.href = n),
			r.click(),
			Object.defineProperty(window, 'devicePixelRatio', { get: () => a, configurable: !0 }),
			createChart(parseInt(e), t.map(Number)),
			await new Promise((e) => setTimeout(e, 1e3)),
			logger.log(`✓ Downloaded ${o.name} PNG (${o.scale}x): ${l.width}x${l.height}px`),
			(s = !0))
	} catch (e) {
		;(logger.error('PNG download failed:', e), showError('Failed to download PNG'), (s = !1))
	}
	if ((t.classList.remove('downloading'), s)) {
		;((a.className = 'fas fa-check'), (a.style.color = '#2ecc71'))
		const e = setTimeout(() => {
			;((a.className = l), (a.style.color = n), downloadAnimations.delete(t))
		}, DROPDOWN_DELAYS.SUCCESS_FEEDBACK)
		downloadAnimations.set(t, e)
	} else {
		;((a.className = 'fas fa-exclamation-circle'), (a.style.color = '#e74c3c'))
		const e = setTimeout(() => {
			;((a.className = l), (a.style.color = n), downloadAnimations.delete(t))
		}, DROPDOWN_DELAYS.ERROR_FEEDBACK)
		downloadAnimations.set(t, e)
	}
}
async function downloadExcel(e) {
	if (!parsedData.fullData || !parsedData.headers)
		return void showError('No data available to export')
	if ('undefined' == typeof XLSX)
		return (
			showError('Excel library not loaded. Please refresh the page.'),
			void logger.error('XLSX library not found')
		)
	downloadAnimations.has(e) && clearTimeout(downloadAnimations.get(e))
	const t = e.querySelector('i:first-child'),
		o = t.className,
		a = t.style.color
	;(e.classList.add('downloading'), (t.className = 'fas fa-spinner'), (t.style.color = ''))
	let l = !1
	try {
		const e = XLSX.utils.book_new(),
			t = [parsedData.headers, ...parsedData.fullData],
			o = XLSX.utils.aoa_to_sheet(t),
			a = parsedData.headers.map((e, t) => {
				const o = Math.max(
					e.length,
					...parsedData.fullData.slice(0, 100).map((e) => String(e[t] || '').length)
				)
				return { wch: Math.min(o + 2, 50) }
			})
		;((o['!cols'] = a), XLSX.utils.book_append_sheet(e, o, 'Data'))
		const n = elements.xAxisColumn.value,
			s = Array.from(document.querySelectorAll('.y-axis-checkbox:checked')).map((e) => e.value),
			r = [
				['Chart Information'],
				[''],
				['Chart Type', elements.chartType.value || 'N/A'],
				['X-Axis Column', parsedData.headers[parseInt(n)] || 'N/A'],
				['Y-Axis Columns', s.map((e) => parsedData.headers[parseInt(e)]).join(', ') || 'N/A'],
				['Total Data Points', parsedData.fullData.length],
				['Generated', new Date().toLocaleString()],
				[''],
				['Color Scheme', elements.colorScheme?.value || 'Default'],
				['Show Legend', elements.showLegend?.checked ? 'Yes' : 'No'],
				['Show Grid', elements.showGrid?.checked ? 'Yes' : 'No'],
				['Show Values', elements.showValues?.checked ? 'Yes' : 'No'],
				[''],
				['Note:', 'To view the chart visualization, download as PNG from the application.'],
			],
			c = XLSX.utils.aoa_to_sheet(r)
		if (
			((c['!cols'] = [{ wch: 20 }, { wch: 40 }]),
			XLSX.utils.book_append_sheet(e, c, 'Chart Info'),
			parsedData.fullData.length > 0 && s.length > 0)
		) {
			const t = []
			;(t.push(['Column Statistics']),
				t.push(['']),
				s.forEach((e) => {
					const o = parseInt(e),
						a = parsedData.headers[o],
						l = parsedData.fullData.map((e) => parseFloat(e[o])).filter((e) => !isNaN(e))
					if (l.length > 0) {
						const e = l.reduce((e, t) => e + t, 0),
							o = e / l.length,
							n = Math.min(...l),
							s = Math.max(...l)
						;(t.push([`Column: ${a}`]),
							t.push(['Count', l.length]),
							t.push(['Sum', e.toFixed(2)]),
							t.push(['Average', o.toFixed(2)]),
							t.push(['Minimum', n]),
							t.push(['Maximum', s]),
							t.push(['']))
					}
				}))
			const o = XLSX.utils.aoa_to_sheet(t)
			;((o['!cols'] = [{ wch: 20 }, { wch: 20 }]), XLSX.utils.book_append_sheet(e, o, 'Statistics'))
		}
		const i = XLSX.write(e, { bookType: 'xlsx', type: 'array' }),
			d = new Blob([i], {
				type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
			}),
			m = URL.createObjectURL(d),
			u = document.createElement('a')
		;((u.download = `chart-data-${Date.now()}.xlsx`),
			(u.href = m),
			u.click(),
			setTimeout(() => URL.revokeObjectURL(m), 100),
			logger.log(
				`✓ Downloaded Excel with ${parsedData.fullData.length} rows, ${parsedData.headers.length} columns`
			),
			(l = !0))
	} catch (e) {
		;(logger.error('Excel export failed:', e), showError('Failed to export to Excel'), (l = !1))
	}
	if ((e.classList.remove('downloading'), l)) {
		;((t.className = 'fas fa-check'), (t.style.color = '#2ecc71'))
		const l = setTimeout(() => {
			;((t.className = o), (t.style.color = a), downloadAnimations.delete(e))
		}, DROPDOWN_DELAYS.SUCCESS_FEEDBACK)
		downloadAnimations.set(e, l)
	} else {
		;((t.className = 'fas fa-exclamation-circle'), (t.style.color = '#e74c3c'))
		const l = setTimeout(() => {
			;((t.className = o), (t.style.color = a), downloadAnimations.delete(e))
		}, DROPDOWN_DELAYS.ERROR_FEEDBACK)
		downloadAnimations.set(e, l)
	}
}
async function downloadCSV(e) {
	if (!parsedData.fullData || !parsedData.headers)
		return void showError('No data available to export')
	downloadAnimations.has(e) && clearTimeout(downloadAnimations.get(e))
	const t = e.querySelector('i:first-child'),
		o = t.className,
		a = t.style.color
	;(e.classList.add('downloading'), (t.className = 'fas fa-spinner'), (t.style.color = ''))
	let l = !1
	try {
		const e = (e) => {
				if (null == e) return ''
				const t = String(e)
				return t.includes(',') || t.includes('"') || t.includes('\n')
					? `"${t.replace(/"/g, '""')}"`
					: t
			},
			t = [
				parsedData.headers.map(e).join(','),
				...parsedData.fullData.map((t) => t.map(e).join(',')),
			].join('\n'),
			o = new Blob(['\ufeff' + t], { type: 'text/csv;charset=utf-8;' }),
			a = URL.createObjectURL(o),
			n = document.createElement('a')
		;((n.download = `chart-data-${Date.now()}.csv`),
			(n.href = a),
			n.click(),
			setTimeout(() => URL.revokeObjectURL(a), 100),
			logger.log(`✓ Downloaded CSV with ${parsedData.fullData.length} rows`),
			(l = !0))
	} catch (e) {
		;(logger.error('CSV export failed:', e), showError('Failed to export to CSV'), (l = !1))
	}
	if ((e.classList.remove('downloading'), l)) {
		;((t.className = 'fas fa-check'), (t.style.color = '#2ecc71'))
		const l = setTimeout(() => {
			;((t.className = o), (t.style.color = a), downloadAnimations.delete(e))
		}, DROPDOWN_DELAYS.SUCCESS_FEEDBACK)
		downloadAnimations.set(e, l)
	} else {
		;((t.className = 'fas fa-exclamation-circle'), (t.style.color = '#e74c3c'))
		const l = setTimeout(() => {
			;((t.className = o), (t.style.color = a), downloadAnimations.delete(e))
		}, DROPDOWN_DELAYS.ERROR_FEEDBACK)
		downloadAnimations.set(e, l)
	}
}
function showDownloadSuccess(e) {
	const t = e.querySelector('i:first-child').className
	;((e.querySelector('i:first-child').className = 'fas fa-check'),
		(e.querySelector('i:first-child').style.color = '#2ecc71'),
		setTimeout(() => {
			;((e.querySelector('i:first-child').className = t),
				(e.querySelector('i:first-child').style.color = ''))
		}, 1500))
}
function downloadPNG() {
	toggleDownloadDropdown()
}
function showError(e) {
	;((elements.errorSpan.textContent = e),
		elements.errorMessage.classList.remove('hidden'),
		logger.error(e))
}
function hideError() {
	elements.errorMessage.classList.add('hidden')
}
function updateKeyboardSelection(e) {
	e.forEach((e, t) => {
		t === selectedIndex
			? (e.classList.add('keyboard-selected'),
				e.scrollIntoView({ block: 'nearest', behavior: 'smooth' }))
			: e.classList.remove('keyboard-selected')
	})
}
function clearKeyboardSelection() {
	selectedIndex = -1
	document.querySelectorAll('.dropdown-item[data-quality]').forEach((e) => {
		e.classList.remove('keyboard-selected')
	})
}
function openDownloadDropdown() {
	if (
		(elements.downloadDropdown.classList.add('show'),
		elements.downloadPngBtn.classList.add('active'),
		'keyboard' === lastInteractionType)
	) {
		selectedIndex = 1
		updateKeyboardSelection(Array.from(document.querySelectorAll('.dropdown-item[data-quality]')))
	} else clearKeyboardSelection()
}
function closeDownloadDropdown() {
	;(dropdownCloseTimer && (clearTimeout(dropdownCloseTimer), (dropdownCloseTimer = null)),
		elements.downloadDropdown.classList.remove('show'),
		elements.downloadPngBtn.classList.remove('active'),
		clearKeyboardSelection())
}
function initializeXAxisDropdown() {
	const e = document.getElementById('xAxisTrigger'),
		t = document.getElementById('xAxisDropdown')
	document.getElementById('xAxisColumn')
	e && t
		? (logger.log('X-axis dropdown initialized successfully'),
			e.addEventListener('click', (e) => {
				e.stopPropagation()
				const o = 'block' === t.style.display
				;(closeAllDropdownsExcept('xAxisDropdown'),
					(t.style.display = o ? 'none' : 'block'),
					setActiveDropdown('xAxisWrapper', 'xAxisDropdown', !o),
					isMobileDevice() &&
						(o ? t.classList.remove('show-mobile') : t.classList.add('show-mobile')))
			}),
			document.addEventListener('click', (e) => {
				e.target.closest('#xAxisWrapper') ||
					((t.style.display = 'none'),
					t.classList.remove('show-mobile'),
					setActiveDropdown('xAxisWrapper', 'xAxisDropdown', !1))
			}))
		: logger.error('X-axis dropdown elements not found!')
}
function populateXAxisDropdown(e, t, o) {
	const a = document.getElementById('xAxisOptions'),
		l = document.getElementById('xAxisTrigger'),
		n = document.getElementById('xAxisColumn')
	if (!a) return void logger.error('xAxisOptions element not found!')
	logger.log('Populating X-axis dropdown with', e.length, 'headers')
	let s = ''
	;(e.forEach((e, a) => {
		let l = 'fa-table',
			n = 'var(--text-secondary)'
		t[a]
			? ((l = 'fa-calendar-alt'), (n = 'var(--accent)'))
			: o[a]
				? ((l = 'fa-hashtag'), (n = 'var(--success)'))
				: ((l = 'fa-font'), (n = 'var(--text-secondary)'))
		const r = isColumnSelectedInYAxis(a)
		s += `\n            <div class="custom-select-option ${r ? 'disabled-option' : ''}" data-value="${a}" ${r ? 'disabled="disabled"' : ''} title="${r ? 'Already selected in Y-axis' : ''}">\n                <i class="fas ${l}" style="color: ${n};"></i>\n                <span>${e}</span>\n                ${r ? '<i class="fas fa-ban" style="margin-left: auto; opacity: 0.5;"></i>' : ''}\n            </div>\n        `
	}),
		(a.innerHTML = s),
		(a.style.display = ''),
		logger.log('Dropdown populated with', e.length, 'options'),
		document.querySelectorAll('#xAxisOptions .custom-select-option').forEach((e) => {
			e.addEventListener('click', function () {
				if (this.hasAttribute('disabled')) return
				const e = this.dataset.value,
					t = this.querySelector('span').textContent,
					o = this.querySelector('i:first-child').className,
					a = this.querySelector('i:first-child').style.color
				;(logger.log('Option clicked:', e, t),
					(n.value = e),
					(l.innerHTML = `\n                <i class="${o}" style="color: ${a};"></i>\n                <span>${t}</span>\n                <i class="fas fa-chevron-down" style="margin-left: auto;"></i>\n            `))
				const s = document.getElementById('xAxisDropdown')
				;(s && (s.style.display = 'none'), n.dispatchEvent(new Event('change')))
			})
		}))
}
function isColumnSelectedInYAxis(e) {
	const t = document.querySelectorAll('.y-axis-checkbox:checked')
	return Array.from(t).some((t) => parseInt(t.value) === e)
}
function updateXAxisDropdownDisabledState() {
	const e = document.querySelectorAll('#xAxisOptions .custom-select-option'),
		t = document.getElementById('xAxisColumn').value
	e.forEach((e) => {
		const o = parseInt(e.dataset.value)
		if (isColumnSelectedInYAxis(o))
			(e.setAttribute('disabled', 'disabled'),
				e.classList.add('disabled-option'),
				e.querySelector('.fa-ban') ||
					(e.innerHTML += '<i class="fas fa-ban" style="margin-left: auto; opacity: 0.5;"></i>'),
				t === o.toString() && clearXAxisSelection())
		else {
			;(e.removeAttribute('disabled'), e.classList.remove('disabled-option'))
			const t = e.querySelector('.fa-ban')
			t && t.remove()
		}
	})
}
function clearXAxisSelection() {
	const e = document.getElementById('xAxisTrigger')
	;((document.getElementById('xAxisColumn').value = ''),
		(e.innerHTML =
			'\n        <i class="fas fa-table"></i>\n        <span>Select column for X-axis</span>\n        <i class="fas fa-chevron-down" style="margin-left: auto;"></i>\n    '))
}
function populateColumnSelectors(e, t, o) {
	;(populateXAxisDropdown(e, o, t),
		(elements.yAxisColumns.innerHTML = e
			.map((e, o) =>
				t[o]
					? `\n                    <label class="checkbox" title="${e}">\n                        <input type="checkbox" class="y-axis-checkbox" value="${o}">\n                        <i class="fas fa-chart-line"></i>\n                        <span>${e}</span>\n                    </label>\n                `
					: ''
			)
			.join('')))
	const a = []
	for (let e = 0; e < t.length; e++) t[e] && a.push(e)
	if (a.length > 0)
		if (
			(setTimeout(() => {
				const e = document.querySelector(
					`#xAxisOptions .custom-select-option[data-value="${a[0]}"]`
				)
				e && !e.hasAttribute('disabled') && e.click()
			}, 0),
			a.length > 1)
		) {
			document.querySelectorAll('.y-axis-checkbox').forEach((e) => {
				parseInt(e.value) === a[1] ? (e.checked = !0) : (e.checked = !1)
			})
		} else {
			document.querySelectorAll('.y-axis-checkbox').forEach((e) => {
				parseInt(e.value) === a[0] ? (e.checked = !0) : (e.checked = !1)
			})
		}
	setTimeout(() => {
		;(updateXAxisDropdownDisabledState(), updateYAxisCheckboxes())
	}, 0)
}
function updateYAxisCheckboxes() {
	const e = document.getElementById('xAxisColumn'),
		t = parseInt(e.value)
	document.querySelectorAll('.y-axis-checkbox').forEach((e) => {
		const o = parseInt(e.value),
			a = e.closest('label')
		isNaN(t) || o !== t
			? ((e.disabled = !1), a && ((a.style.opacity = ''), (a.style.cursor = ''), (a.title = '')))
			: ((e.disabled = !0),
				(e.checked = !1),
				a &&
					((a.style.opacity = '0.5'),
					(a.style.cursor = 'not-allowed'),
					(a.title = 'This column is used for X-axis')))
	})
}
function setupColumnSelectionHandlers() {
	const e = document.getElementById('xAxisColumn')
	;(e &&
		e.addEventListener('change', function () {
			updateYAxisCheckboxes()
		}),
		elements.yAxisColumns.addEventListener('change', function (e) {
			e.target.classList.contains('y-axis-checkbox') && updateXAxisDropdownDisabledState()
		}))
}
function parseExcelFile(e) {
	return new Promise((t, o) => {
		const a = new FileReader()
		;((a.onload = (e) => {
			try {
				const o = new Uint8Array(e.target.result),
					a = XLSX.read(o, { type: 'array' }),
					l = a.SheetNames[0],
					n = a.Sheets[l],
					s = XLSX.utils.sheet_to_csv(n, { blankrows: !1, FS: ',', RS: '\n' })
				;(logger.log('Excel parsed successfully, rows:', s.split('\n').length), t(s))
			} catch (e) {
				;(logger.error('Excel parsing error:', e), o(e))
			}
		}),
			(a.onerror = (e) => o(e)),
			a.readAsArrayBuffer(e))
	})
}
function detectDelimiter(e) {
	logger.log('Detecting delimiter for line:', e)
	const t = [
		{ char: '\t', name: 'TSV', count: 0 },
		{ char: ',', name: 'CSV', count: 0 },
		{ char: ';', name: 'European CSV', count: 0 },
		{ char: '|', name: 'Pipe-delimited', count: 0 },
	]
	return (
		t.forEach((t) => {
			const o = '\t' === t.char ? /\t/g : new RegExp('\\' + t.char, 'g'),
				a = e.match(o)
			;((t.count = a ? a.length : 0), logger.log(`  ${t.name} count:`, t.count))
		}),
		t.sort((e, t) => t.count - e.count),
		0 === t[0].count
			? (logger.log('No delimiters found, defaulting to CSV'), ',')
			: (logger.log(
					`Selected ${t[0].name} with delimiter:`,
					'\t' === t[0].char ? 'tab' : t[0].char
				),
				t[0].char)
	)
}
function parseDelimitedFile(e) {
	logger.log('parseDelimitedFile called with text length:', e.length)
	const t = e.split('\n').filter((e) => '' !== e.trim())
	if ((logger.log('Lines after split and filter:', t.length), t.length < 2))
		throw new Error('File must have header and at least one data row')
	;(logger.log('First line:', t[0]), logger.log('Second line:', t[1]))
	let o = 0,
		a = t[0]
	const l = detectDelimiter(a)
	logger.log('Using delimiter:', '\t' === l ? 'TAB' : l)
	const n = (a.match(new RegExp('\t' === l ? '\t' : '\\' + l, 'g')) || []).length,
		s = t[1] ? (t[1].match(new RegExp('\t' === l ? '\t' : '\\' + l, 'g')) || []).length : 0
	;(logger.log('First line delimiter count:', n),
		logger.log('Second line delimiter count:', s),
		n < s / 2 && (logger.log('Detected title row:', t[0]), (o = 1)))
	const r = parseDelimitedLine(t[o], l)
	logger.log('Headers:', r)
	const c = o + 1
	logger.log('Data starts at line:', c + 1)
	const i = [],
		d = new Array(r.length).fill(!0),
		m = new Array(r.length).fill(!1)
	for (let e = c; e < Math.min(t.length, c + 10); e++) {
		if (!t[e].trim()) continue
		logger.log(`Parsing row ${e}:`, t[e].substring(0, 50))
		const o = parseDelimitedLine(t[e], l)
		for (logger.log('Parsed row:', o); o.length < r.length; ) o.push('')
		;(i.push(o),
			o.forEach((e, t) => {
				if (t < r.length) {
					const o = parseFloat(e)
					;(isNaN(o) && '' !== e.trim() && (d[t] = !1), isValidDate(e) && (m[t] = !0))
				}
			}))
	}
	;(logger.log('Preview rows parsed:', i.length),
		logger.log('Numeric columns:', d),
		logger.log('Date columns:', m))
	const u = []
	for (let e = c; e < t.length; e++) {
		if (!t[e].trim()) continue
		const o = parseDelimitedLine(t[e], l)
		for (; o.length < r.length; ) o.push('')
		u.push(o)
	}
	logger.log('Total data rows:', u.length)
	const p = 1 === o ? t[0] : null
	return {
		headers: r,
		title: p,
		rows: i,
		numericColumns: d,
		dateColumns: m,
		fullData: u,
		delimiter: l,
	}
}
function parseDelimitedLine(e, t) {
	const o = []
	let a = '',
		l = !1
	for (let n = 0; n < e.length; n++) {
		const s = e[n]
		'"' === s ? (l = !l) : s !== t || l ? (a += s) : (o.push(a.trim()), (a = ''))
	}
	return (o.push(a.trim()), o)
}
function updateAppWithParsedData(e) {
	;((parsedData = e),
		displayPreview(e.headers, e.rows, e.title),
		populateColumnSelectors(e.headers, e.numericColumns, e.dateColumns),
		elements.previewSection.classList.remove('hidden'),
		elements.columnSection.classList.remove('hidden'),
		(elements.generateBtn.disabled = !1),
		setTimeout(() => {
			;(updateXAxisDropdownDisabledState(), updateYAxisCheckboxes())
		}, 0))
}
function initializeLanguageSelector() {
	const e = document.getElementById('languageToggle'),
		t = document.getElementById('languageDropdown')
	if (!e || !t) return
	const o = () => {
		const t = e.querySelector('span')
		t && (t.textContent = currentLanguage.toUpperCase())
	}
	;(o(),
		e.addEventListener('click', (e) => {
			;(e.stopPropagation(), t.classList.toggle('show'))
		}),
		document.querySelectorAll('.language-option').forEach((e) => {
			e.addEventListener('click', () => {
				const a = e.dataset.lang
				;(setLanguage(a), o(), t.classList.remove('show'))
			})
		}),
		document.addEventListener('click', (e) => {
			e.target.closest('.language-selector') || t.classList.remove('show')
		}),
		logger.log('Language selector initialized'))
}
document.addEventListener('DOMContentLoaded', async () => {
	;(logger.log('DOM loaded, initializing...'),
		initializeLanguage(),
		initializeLanguageSelector(),
		initializeTheme(),
		initializeCustomSelect(),
		initializeXAxisDropdown(),
		initializeSortDataSelect(),
		initializeScaleTypeSelect(),
		await loadCustomColors(),
		'custom' === elements.colorScheme.value
			? ((elements.colorPaletteGroup.style.display = 'block'), renderColorPalette())
			: (elements.colorPaletteGroup.style.display = 'none'),
		setupEventListeners())
})
