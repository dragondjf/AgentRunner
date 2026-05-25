/**
 * Background script for HAR Recorder
 * 监听标签页切换事件并通知内容脚本
 */

// 监听标签页激活事件
chrome.tabs.onActivated.addListener(async (activeInfo) => {
  try {
    // 获取激活的标签页信息
    const tab = await chrome.tabs.get(activeInfo.tabId);
    
    // 向标签页发送消息，通知HAR录制器切换到新标签页
    chrome.tabs.sendMessage(activeInfo.tabId, {
      action: "tabActivated",
      tabId: activeInfo.tabId,
      windowId: activeInfo.windowId
    }).catch(error => {
      // 忽略没有监听器的错误
      if (error.message.includes("Could not establish connection")) {
        return;
      }
      console.warn("发送标签页激活消息失败:", error);
    });
  } catch (error) {
    console.warn("处理标签页激活事件失败:", error);
  }
});

// 监听标签页更新事件
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  // 当标签页加载完成时，检查是否需要重新连接HAR录制器
  if (changeInfo.status === "complete") {
    chrome.tabs.sendMessage(tabId, {
      action: "tabUpdated",
      tabId: tabId,
      url: tab.url
    }).catch(error => {
      // 忽略没有监听器的错误
      if (error.message.includes("Could not establish connection")) {
        return;
      }
      console.warn("发送标签页更新消息失败:", error);
    });
  }
});