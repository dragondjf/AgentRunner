/**
 * auto-chart.js — 一键图表分析 自动桥接模块
 *
 * 与 DataTableView 的"一键图表分析"按钮配合工作：
 *   1. 按钮生成 CSV 数据 → chrome.storage.session + clipboard（双保险）
 *   2. 打开 chartmaker/index.html#auto-chart 新标签页
 *   3. 本模块检测 #auto-chart hash，从 storage（主）或 clipboard（备）读取数据
 *   4. 自动解析、自动选列、自动生成可视化图表
 *
 * 独立文件，不影响 chartmaker 原有功能。
 */

;(function () {
	'use strict'

	// ── 等待 app.js 全局函数就绪 ──────────────────────
	function waitForApp(callback, maxRetries, interval) {
		maxRetries = maxRetries || 60
		interval = interval || 150
		var retries = 0

		function check() {
			if (
				typeof parseDelimitedFile === 'function' &&
				typeof updateAppWithParsedData === 'function' &&
				typeof generateChart === 'function'
			) {
				callback()
			} else if (retries < maxRetries) {
				retries++
				setTimeout(check, interval)
			} else {
				console.error('[auto-chart] Timed out waiting for app.js globals')
			}
		}

		check()
	}

	// ── 智能自动选列 ──────────────────────────────────
	// X: 优先字符串/日期列，兜底第一列
	// Y: 所有非 X 的数字列
	function autoSelectColumns(parsedData) {
		var headers = parsedData.headers
		var numericColumns = parsedData.numericColumns
		if (!headers || headers.length === 0) return null

		// Find best X column
		var xColIdx = 0
		for (var i = 0; i < headers.length; i++) {
			if (!numericColumns[i]) {
				xColIdx = i
				break
			}
		}

		// Find Y columns (numeric, not X)
		var yColIdxs = []
		for (var j = 0; j < headers.length; j++) {
			if (j !== xColIdx && numericColumns[j]) {
				yColIdxs.push(j)
			}
		}

		// Fallback: no numeric columns found
		if (yColIdxs.length === 0) {
			for (var k = 0; k < headers.length; k++) {
				if (k !== xColIdx) yColIdxs.push(k)
			}
		}
		if (yColIdxs.length === 0 && headers.length > 1) {
			yColIdxs.push(xColIdx === 0 ? 1 : 0)
		}

		// Apply X-axis
		var xDropdown = document.getElementById('xAxisColumn')
		if (xDropdown) {
			xDropdown.value = String(xColIdx)
			xDropdown.dispatchEvent(new Event('change', { bubbles: true }))
		}

		// Apply Y-axis
		var yCheckboxes = document.querySelectorAll('.y-axis-checkbox')
		yCheckboxes.forEach(function (cb) {
			var shouldCheck = yColIdxs.indexOf(parseInt(cb.value, 10)) !== -1
			if (cb.checked !== shouldCheck) {
				cb.checked = shouldCheck
				cb.dispatchEvent(new Event('change', { bubbles: true }))
			}
		})

		return { xColIdx: xColIdx, yColIdxs: yColIdxs }
	}

	// ── 数据处理 + 自动图表生成 ──────────────────────
	function processData(csvText) {
		waitForApp(function () {
			try {
				var parsed = parseDelimitedFile(csvText)
				console.log(
					'[auto-chart] Parsed:',
					parsed.headers.length,
					'headers ×',
					parsed.fullData.length,
					'rows'
				)

				updateAppWithParsedData(parsed)

				// Wait for DOM to settle before auto-selecting columns
				setTimeout(function () {
					var sel = autoSelectColumns(parsed)

					// Wait for X/Y selection to propagate to dependent UI
					setTimeout(function () {
						var yChecked = document.querySelectorAll('.y-axis-checkbox:checked')
						if (yChecked.length === 0 && sel && sel.yColIdxs.length > 0) {
							// Retry Y-axis selection once if it didn't take
							var yCheckboxes = document.querySelectorAll('.y-axis-checkbox')
							yCheckboxes.forEach(function (cb) {
								if (sel.yColIdxs.indexOf(parseInt(cb.value, 10)) !== -1) {
									cb.checked = true
									cb.dispatchEvent(new Event('change', { bubbles: true }))
								}
							})
						}

						// Wait again for UI state to be ready
						setTimeout(function () {
							var finalYChecked = document.querySelectorAll('.y-axis-checkbox:checked')
							if (finalYChecked.length > 0) {
								console.log('[auto-chart] Auto-generating chart...')
								generateChart()
							} else {
								console.warn('[auto-chart] No Y-axis columns selected, chart skipped')
							}
						}, 500)
					}, 400)
				}, 400)
			} catch (e) {
				console.error('[auto-chart] Parse error:', e)
			}
		})
	}

	// ── 主入口：检测 hash，读取数据 ───────────────────
	function runAutoChart() {
		console.log('[auto-chart] Starting auto-chart bridge...')

		// Primary path: chrome.storage.session (MV3)
		if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
			chrome.storage.session.get(['chart_auto_data'], function (result) {
				if (
					result &&
					result.chart_auto_data &&
					typeof result.chart_auto_data === 'string' &&
					result.chart_auto_data.trim() !== ''
				) {
					console.log(
						'[auto-chart] Data loaded from chrome.storage.session (' +
							result.chart_auto_data.length +
							' chars)'
					)
					processData(result.chart_auto_data)
					// Clean up
					chrome.storage.session.remove('chart_auto_data', function () {
						console.log('[auto-chart] Storage data cleaned up')
					})
				} else {
					console.log('[auto-chart] No data in storage, trying clipboard fallback')
					readFromClipboard()
				}
			})
		} else {
			console.log('[auto-chart] chrome.storage.session unavailable, trying clipboard')
			readFromClipboard()
		}
	}

	function readFromClipboard() {
		if (navigator.clipboard && navigator.clipboard.readText) {
			navigator.clipboard
				.readText()
				.then(function (text) {
					if (text && text.trim()) {
						console.log('[auto-chart] Data loaded from clipboard (' + text.length + ' chars)')
						processData(text)
					} else {
						console.warn('[auto-chart] Clipboard is empty')
					}
				})
				.catch(function (err) {
					console.error('[auto-chart] Clipboard read failed:', err)
				})
		} else {
			console.warn('[auto-chart] Clipboard API not available')
		}
	}

	// ── 初始化 ─────────────────────────────────────────
	if (window.location.hash === '#auto-chart') {
		console.log('[auto-chart] Hash #auto-chart detected')
		if (document.readyState === 'loading') {
			document.addEventListener('DOMContentLoaded', function () {
				// Give app.js a head start, then poll for globals
				setTimeout(runAutoChart, 100)
			})
		} else {
			// DOM already loaded, but app.js might still be initializing
			setTimeout(runAutoChart, 100)
		}
	}
})()
