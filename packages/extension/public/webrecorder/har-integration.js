/**
 * HAR Integration - HAR录制功能集成脚本
 * 集成到现有的 sidepanel 功能中
 */

// 等待DOM加载完成
document.addEventListener('DOMContentLoaded', function() {
    console.log("DOM加载完成，开始初始化HAR录制器");
    
    // 初始化HAR录制器
    try {
        window.harRecorder = new HARRecorder();
        console.log("HAR录制器初始化成功");
    } catch (error) {
        console.error("HAR录制器初始化失败:", error);
        return;
    }
    
    // 绑定HAR录制按钮事件
    const harToggleBtn = document.getElementById('harToggleBtn');
    if (harToggleBtn) {
        console.log("找到HAR录制按钮，绑定点击事件");
        harToggleBtn.addEventListener('click', function(event) {
            console.log("HAR录制按钮被点击");
            toggleHarRecording(event);
        });
    } else {
        console.log("未找到HAR录制按钮");
    }
    
    // 定期更新HAR统计信息
    setInterval(updateHarStats, 1000);
    
    // 监听标签页激活事件
    if (chrome && chrome.tabs && chrome.tabs.onActivated) {
        chrome.tabs.onActivated.addListener(handleTabActivated);
    }
    
    console.log("HAR集成脚本初始化完成");
});

/**
 * 处理标签页激活事件
 */
async function handleTabActivated(activeInfo) {
    // 如果HAR录制正在进行中，切换到新标签页并继续录制
    if (window.harRecorder && window.harRecorder.isRecording) {
        try {
            await window.harRecorder.switchToNewTab();
        } catch (error) {
            console.error('切换标签页并继续HAR录制失败:', error);
        }
    }
}

/**
 * 切换HAR录制状态
 */
async function toggleHarRecording(event) {
    console.log("进入toggleHarRecording函数");
    const harToggleBtn = document.getElementById('harToggleBtn');
    const harStatus = document.getElementById('harStatus');
    const icon = harToggleBtn.querySelector('.icon');
    
    try {
        if (window.harRecorder.isRecording) {
            console.log("停止HAR录制");
            // 停止录制
            const harData = window.harRecorder.stopRecording();
            
            // 更新UI
            harToggleBtn.classList.remove('recording');
            harToggleBtn.querySelector('span:last-child').textContent = 'HAR录制';
            icon.textContent = '🌐';
            harStatus.style.display = 'none';
            
            // 自动导出HAR文件
            if (harData && harData.log && harData.log.entries.length > 0) {
                const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
                const filename = `network-traffic-${timestamp}.har`;
                console.log(filename)
                await window.harRecorder.exportHar(filename);
                
                // 显示成功提示
                showNotification(`HAR录制已停止，已导出 ${harData.log.entries.length} 个网络请求`, 'success');
            } else {
                showNotification('HAR录制已停止，但没有捕获到网络请求', 'warning');
            }
        } else {
            console.log("开始HAR录制，重新初始化HARRecorder");
            // 重新初始化HARRecorder以确保数据干净
            window.harRecorder = new HARRecorder();
            
            // 开始录制
            const started = await window.harRecorder.startRecording();
            
            if (started) {
                // 更新UI
                harToggleBtn.classList.add('recording');
                harToggleBtn.querySelector('span:last-child').textContent = '停止录制';
                icon.textContent = '⏹️';
                harStatus.style.display = 'block';
                
                // 清零统计信息显示
                const requestCount = document.getElementById('harRequestCount');
                const successCount = document.getElementById('harSuccessCount');
                const errorCount = document.getElementById('harErrorCount');
                if (requestCount) requestCount.textContent = '0';
                if (successCount) successCount.textContent = '0';
                if (errorCount) errorCount.textContent = '0';
                
                showNotification('HAR录制已开始，请执行网络操作', 'info');
            } else {
                showNotification('HAR录制启动失败，请检查权限设置', 'error');
            }
        }
    } catch (error) {
        console.error('HAR录制操作失败:', error);
        showNotification('HAR录制操作失败: ' + error.message, 'error');
    }
}

/**
 * 导出HAR文件
 */
async function exportHarFile() {
    try {
        if (!window.harRecorder.isRecording && window.harRecorder.getHarData().log.entries.length === 0) {
            showNotification('没有可导出的HAR数据，请先开始录制', 'warning');
            return;
        }

        // 如果正在录制，先停止
        if (window.harRecorder.isRecording) {
            const harData = window.harRecorder.stopRecording();
            
            // 更新UI
            const harToggleBtn = document.getElementById('harToggleBtn');
            const harStatus = document.getElementById('harStatus');
            harToggleBtn.classList.remove('recording');
            harToggleBtn.querySelector('span:last-child').textContent = 'HAR录制';
            harToggleBtn.querySelector('.icon').textContent = '🌐';
            harStatus.style.display = 'none';
        }

        // 导出HAR文件
        const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
        const filename = `network-traffic-${timestamp}.har`;
        await window.harRecorder.exportHar(filename);
        
        showNotification('HAR文件导出成功', 'success');
        
        // 关闭导出下拉菜单
        const exportDropdown = document.getElementById('exportDropdown');
        const exportBtn = document.getElementById('exportBtn');
        if (exportDropdown && exportBtn) {
            exportDropdown.parentElement.classList.remove('active');
        }
        
    } catch (error) {
        console.error('HAR导出失败:', error);
        showNotification('HAR导出失败: ' + error.message, 'error');
    }
}

/**
 * 更新HAR统计信息
 */
function updateHarStats() {
    if (!window.harRecorder.isRecording) return;

    const stats = window.harRecorder.getStats();
    const requestCount = document.getElementById('harRequestCount');
    const successCount = document.getElementById('harSuccessCount');
    const errorCount = document.getElementById('harErrorCount');

    if (requestCount) requestCount.textContent = stats.totalRequests;
    if (successCount) successCount.textContent = stats.successRequests;
    if (errorCount) errorCount.textContent = stats.errorRequests;
}

/**
 * 显示通知消息
 */
function showNotification(message, type = 'info') {
    // 移除已存在的通知
    const existingNotification = document.querySelector('.har-notification');
    if (existingNotification) {
        existingNotification.remove();
    }

    // 创建通知元素
    const notification = document.createElement('div');
    notification.className = 'har-notification';
    
    // 设置样式
    const colors = {
        success: 'linear-gradient(135deg, #10b981, #059669)',
        error: 'linear-gradient(135deg, #ef4444, #dc2626)',
        warning: 'linear-gradient(135deg, #f59e0b, #d97706)',
        info: 'linear-gradient(135deg, #3b82f6, #1d4ed8)'
    };

    const icons = {
        success: '✅',
        error: '❌',
        warning: '⚠️',
        info: 'ℹ️'
    };

    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: ${colors[type]};
        color: white;
        padding: 12px 20px;
        border-radius: 8px;
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
        z-index: 10000;
        font-size: 14px;
        font-weight: 500;
        max-width: 300px;
        word-wrap: break-word;
        animation: slideInRight 0.3s ease;
        display: flex;
        align-items: center;
        gap: 8px;
    `;

    notification.innerHTML = `<span>${icons[type]}</span><span>${message}</span>`;

    // 添加动画样式
    const style = document.createElement('style');
    style.textContent = `
        @keyframes slideInRight {
            from {
                transform: translateX(100%);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        @keyframes slideOutRight {
            from {
                transform: translateX(0);
                opacity: 1;
            }
            to {
                transform: translateX(100%);
                opacity: 0;
            }
        }
    `;
    document.head.appendChild(style);

    document.body.appendChild(notification);

    // 3秒后自动移除
    setTimeout(() => {
        if (notification.parentNode) {
            notification.style.animation = 'slideOutRight 0.3s ease';
            setTimeout(() => {
                if (notification.parentNode) {
                    notification.remove();
                }
            }, 300);
        }
    }, 3000);
}

// 全局函数，供其他脚本调用
window.toggleHarRecording = toggleHarRecording;
window.exportHarFile = exportHarFile;
// window.showHARNotification = showNotification; // 暂时注释掉避免lint错误

// 提供给外部调用的自动同步函数
window.syncHarWithMainRecording = async function(isMainRecording) {
    try {
        if (isMainRecording && !window.harRecorder.isRecording) {
            // 主录制开始，自动开始HAR录制
            console.log("========1=========")
            const started = await window.harRecorder.startRecording();
            if (started) {
                 console.log("========2=========")
                // 更新UI状态
                const harToggleBtn = document.getElementById('harToggleBtn');
                const harStatus = document.getElementById('harStatus');
                const icon = harToggleBtn.querySelector('.icon');
                
                harToggleBtn.classList.add('recording');
                harToggleBtn.querySelector('span:last-child').textContent = '停止录制';
                icon.textContent = '⏹️';
                harStatus.style.display = 'block';
                
                console.log('HAR录制已自动启动');
            }
        } else if (!isMainRecording && window.harRecorder.isRecording) {
            // 主录制结束，自动停止HAR录制并导出
            const harData = window.harRecorder.stopRecording();
            
            // 更新UI状态
            const harToggleBtn = document.getElementById('harToggleBtn');
            const harStatus = document.getElementById('harStatus');
            const icon = harToggleBtn.querySelector('.icon');
            
            harToggleBtn.classList.remove('recording');
            harToggleBtn.querySelector('span:last-child').textContent = 'HAR录制';
            icon.textContent = '🌐';
            harStatus.style.display = 'none';
            
            // 自动导出HAR文件
            if (harData && harData.log && harData.log.entries.length > 0) {
                const timestamp = new Date().toISOString().slice(0, 19).replace(/:/g, '-');
                const filename = `network-traffic-${timestamp}.har`;
                await window.harRecorder.exportHar(filename);
                
                console.log(`HAR录制已自动停止，已导出 ${harData.log.entries.length} 个网络请求`);
                showNotification(`HAR录制已自动停止，已导出 ${harData.log.entries.length} 个网络请求`, 'success');
            }
        }
    } catch (error) {
        console.error('自动同步HAR录制失败:', error);
        showNotification('自动同步HAR录制失败: ' + error.message, 'error');
    }
};

// 获取当前HAR数据（用于主导出功能）
window.getCurrentHarData = function() {
    if (window.harRecorder && window.harRecorder.getHarData()) {
        return window.harRecorder.getHarData();
    }
    return null;
};

// 导出模块
window.HARIntegration = {
    toggleRecording: toggleHarRecording,
    exportFile: exportHarFile,
    showNotification: showNotification,
    getRecorder: () => window.harRecorder
};