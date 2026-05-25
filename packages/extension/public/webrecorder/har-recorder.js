/**
 * HAR Recorder - HTTP Archive 录制工具
 * 用于录制网络请求并生成 HAR 格式文件
 */

class HARRecorder {
    constructor() {
        this.version = "2.2.1-FIXED"; // 版本标识
        this.isRecording = false;
        this.harData = {
            "log": {
                "version": "1.2",
                "creator": {
                    "name": "WebRecorder2 HAR Extension",
                    "version": "2.2.0"
                },
                "entries": [],
                "pages": []
            }
        };
        this.currentPage = null;
        this.requestIdMap = new Map(); // 用于跟踪请求ID
        this.startTime = null;
    }

    /**
     * 开始录制网络请求
     */
    async startRecording() {
        if (this.isRecording) {
            console.warn('HAR录制已经在进行中');
            return;
        }

        this.clearData();

        this.isRecording = true;
        this.startTime = new Date().toISOString();
        this.harData.log.pages = [];
        this.requestIdMap.clear();

        // 获取当前活动标签页
        const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tabs.length > 0) {
            const tab = tabs[0];
            this.currentPage = {
                "startedDateTime": this.startTime,
                "id": `page_${Date.now()}`,
                "title": tab.title || "Unknown Page",
                "pageTimings": {
                    "onContentLoad": -1,
                    "onLoad": -1
                }
            };
            this.harData.log.pages.push(this.currentPage);
        }

        // 添加网络请求监听器
        this.setupNetworkListeners();

        console.log('HAR录制已开始');
        return true;
    }

    /**
     * 停止录制网络请求
     */
    stopRecording() {
        if (!this.isRecording) {
            console.warn('HAR录制未在进行中');
            return null;
        }

        this.isRecording = false;
        this.removeNetworkListeners();

        console.log('HAR录制已停止');
        return this.getHarData();
    }

    /**
     * 设置网络请求监听器
     */
    setupNetworkListeners() {
        // 优先使用debugger监听器，因为它提供更详细的网络信息
        if (chrome.debugger) {
            this.setupDebuggerListener();
        } else if (chrome.webRequest) {
            // 如果没有debugger权限，则使用webRequest API
            this.setupWebRequestListeners();
        }
    }

    /**
     * 移除网络请求监听器
     */
    removeNetworkListeners() {
        // 移除webRequest监听器
        if (chrome.webRequest) {
            if (this.onRequestStarted) {
                chrome.webRequest.onBeforeRequest.removeListener(this.onRequestStarted);
            }
            if (this.onRequestCompleted) {
                chrome.webRequest.onCompleted.removeListener(this.onRequestCompleted);
            }
            if (this.onRequestErrorOccurred) {
                chrome.webRequest.onErrorOccurred.removeListener(this.onRequestErrorOccurred);
            }
        }

        // 移除调试器监听器
        if (chrome.debugger && this.debuggerTarget) {
            // 移除事件监听器
            if (this.debuggerListener) {
                chrome.debugger.onEvent.removeListener(this.debuggerListener);
                this.debuggerListener = null;
            }
            
            // 分离调试器
            chrome.debugger.detach(this.debuggerTarget).catch(error => {
                console.warn('分离调试器失败:', error);
            });
            this.debuggerTarget = null;
        }
    }

    /**
     * 切换到新的标签页并继续录制
     */
    async switchToNewTab() {
        if (!this.isRecording) {
            console.warn('HAR录制未在进行中，无法切换标签页');
            return;
        }

        // 重新设置网络监听器以适应新的标签页
        this.removeNetworkListeners();
        this.setupNetworkListeners();

        console.log('已切换到新标签页并继续录制');
    }

    /**
     * 设置Debugger监听器以获取更详细的网络信息
     */
    async setupDebuggerListener() {
        try {
            const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
            if (tabs.length > 0) {
                const newDebuggerTarget = { tabId: tabs[0].id };
                
                // 如果已经附加到调试器，先分离
                if (this.debuggerTarget) {
                    try {
                        await chrome.debugger.detach(this.debuggerTarget);
                    } catch (error) {
                        console.warn('分离调试器失败:', error);
                    }
                }
                
                // 附加到新的调试器目标
                this.debuggerTarget = newDebuggerTarget;
                await chrome.debugger.attach(this.debuggerTarget, "1.3");
                await chrome.debugger.sendCommand(this.debuggerTarget, "Network.enable");

                // 移除旧的事件监听器（如果存在）
                if (this.debuggerListener) {
                    chrome.debugger.onEvent.removeListener(this.debuggerListener);
                }
                
                // 创建新的事件监听器并保存引用
                this.debuggerListener = (source, method, params) => {
                    if (source.tabId !== this.debuggerTarget.tabId) return;

                    if (method === "Network.requestWillBeSent") {
                        this.handleDebuggerRequest(params);
                    } else if (method === "Network.responseReceived") {
                        this.handleDebuggerResponse(params);
                    } else if (method === "Network.loadingFinished") {
                        this.handleDebuggerLoadingFinished(params);
                    } else if (method === "Network.loadingFailed") {
                        this.handleDebuggerLoadingFailed(params);
                    }
                };
                
                // 添加事件监听器
                chrome.debugger.onEvent.addListener(this.debuggerListener);
            }
        } catch (error) {
            console.warn('无法启用调试器监听:', error);
        }
    }

    /**
     * 处理调试器请求事件
     */
    handleDebuggerRequest(params) {
        // 检查是否已经存在相同请求ID的条目，避免重复记录
        if (this.requestIdMap.has(params.requestId)) {
            return; // 已经存在，直接返回
        }
        
        const entry = {
            "pageref": this.currentPage ? this.currentPage.id : "",
            "startedDateTime": new Date(params.timestamp * 1000).toISOString(),
            "time": 0,
            "request": {
                "method": params.request.method,
                "url": params.request.url,
                "httpVersion": "",
                "cookies": [],
                "headers": this.convertHeaders(params.request.headers),
                "queryString": this.parseQueryString(params.request.url),
                "postData": params.request.postData ? {
                    "mimeType": params.request.postData.mimeType || "",
                    "text": params.request.postData.text || "",
                    "params": []
                } : undefined,
                "headersSize": -1,
                "bodySize": params.request.postData && params.request.postData.text ? params.request.postData.text.length : 0
            },
            "response": {
                "status": 0,
                "statusText": "",
                "httpVersion": "",
                "cookies": [],
                "headers": [],
                "content": {
                    "size": 0,
                    "mimeType": "",
                    "compression": 0
                },
                "redirectURL": "",
                "headersSize": -1,
                "bodySize": -1
            },
            "cache": {},
            "timings": {
                "send": -1,
                "wait": -1,
                "receive": -1
            },
            "comment": ""
        };

        this.requestIdMap.set(params.requestId, entry);
        this.harData.log.entries.push(entry);
    }

    /**
     * 处理调试器响应事件
     */
    handleDebuggerResponse(params) {
        const entry = this.requestIdMap.get(params.requestId);
        if (entry) {
            entry.response.status = params.response.status;
            entry.response.statusText = params.response.statusText;
            entry.response.httpVersion = params.response.protocol || "unknown";
            entry.response.headers = this.convertHeaders(params.response.headers);
            entry.response.content.mimeType = params.response.mimeType;
            entry.response.content.size = params.response.contentLength || 0;
        }
    }

    /**
     * 处理调试器加载完成事件
     */
    handleDebuggerLoadingFinished(params) {
        const entry = this.requestIdMap.get(params.requestId);
        if (entry) {
            entry.time = Math.round(params.timestamp * 1000 - new Date(entry.startedDateTime).getTime());
            entry.response.bodySize = params.encodedDataLength;
            entry.timings.receive = params.timestamp;
        }
    }

    /**
     * 处理调试器加载失败事件
     */
    handleDebuggerLoadingFailed(params) {
        const entry = this.requestIdMap.get(params.requestId);
        if (entry) {
            entry.response.status = 0;
            entry.response.statusText = params.errorText;
            entry.timings.receive = -1;
        }
    }

    /**
     * 创建HAR条目
     */
    createHarEntry(details) {
        return {
            "pageref": this.currentPage ? this.currentPage.id : "",
            "startedDateTime": new Date(details.timeStamp).toISOString(),
            "time": 0,
            "request": {
                "method": details.method,
                "url": details.url,
                "httpVersion": "",
                "cookies": [],
                "headers": this.convertHeaders(details.requestHeaders),
                "queryString": this.parseQueryString(details.url),
                "postData": details.requestBody ? this.createPostData(details.requestBody) : undefined,
                "headersSize": -1,
                "bodySize": details.requestBody ? this.calculateBodySize(details.requestBody) : 0
            },
            "response": {
                "status": 0,
                "statusText": "",
                "httpVersion": "",
                "cookies": [],
                "headers": [],
                "content": {
                    "size": 0,
                    "mimeType": "",
                    "compression": 0
                },
                "redirectURL": "",
                "headersSize": -1,
                "bodySize": -1
            },
            "cache": {},
            "timings": {
                "send": -1,
                "wait": -1,
                "receive": -1
            },
            "comment": ""
        };
    }

    /**
     * 更新HAR条目
     */
    updateHarEntry(entry, details) {
        entry.response.status = details.statusCode;
        entry.response.statusText = details.statusLine || "";
        entry.response.headers = this.convertHeaders(details.responseHeaders);

        // 安全地获取Content-Type
        if (details.responseHeaders) {
            const headers = this.convertHeaders(details.responseHeaders);
            const contentType = headers.find(h =>
                h.name.toLowerCase() === 'content-type'
            );
            if (contentType) {
                entry.response.content.mimeType = contentType.value;
            }
        }

        // 计算时间
        const endTime = details.timeStamp;
        const startTime = new Date(entry.startedDateTime).getTime();
        entry.time = endTime - startTime;
    }

    /**
     * 转换头部信息格式
     */
    convertHeaders(headers) {
        if (!headers) return [];

        // 处理数组格式的headers
        if (Array.isArray(headers)) {
            return headers.map(header => ({
                "name": header.name,
                "value": header.value
            }));
        }

        // 处理对象格式的headers
        if (typeof headers === 'object') {
            return Object.entries(headers).map(([name, value]) => ({
                "name": name,
                "value": Array.isArray(value) ? value.join(', ') : String(value)
            }));
        }

        // 处理字符串格式（可能是JSON字符串）
        if (typeof headers === 'string') {
            try {
                const parsed = JSON.parse(headers);
                return this.convertHeaders(parsed); // 递归调用
            } catch (error) {
                console.warn('无法解析headers字符串:', headers);
                return [];
            }
        }

        return [];
    }

    /**
     * 解析查询字符串
     */
    parseQueryString(url) {
        try {
            const urlObj = new URL(url);
            const params = [];
            urlObj.searchParams.forEach((value, name) => {
                params.push({
                    "name": name,
                    "value": value
                });
            });
            return params;
        } catch (error) {
            return [];
        }
    }

    /**
     * 创建POST数据
     */
    createPostData(requestBody) {
        if (requestBody.formData) {
            return {
                "mimeType": "application/x-www-form-urlencoded",
                "params": Object.entries(requestBody.formData).map(([name, value]) => ({
                    "name": name,
                    "value": Array.isArray(value) ? value.join(',') : value
                }))
            };
        } else if (requestBody.raw) {
            // 处理原始数据
            const decoder = new TextDecoder();
            let text = "";
            for (const raw of requestBody.raw) {
                if (raw.bytes) {
                    text += decoder.decode(new Uint8Array(raw.bytes));
                }
            }
            return {
                "mimeType": "application/octet-stream",
                "text": text,
                "params": []
            };
        }
        return undefined;
    }

    /**
     * 计算请求体大小
     */
    calculateBodySize(requestBody) {
        if (requestBody.formData) {
            return JSON.stringify(requestBody.formData).length;
        } else if (requestBody.raw) {
            return requestBody.raw.reduce((size, raw) =>
                size + (raw.bytes ? raw.bytes.length : 0), 0
            );
        }
        return 0;
    }

    /**
     * 获取HAR数据
     */
    getHarData() {
        return JSON.parse(JSON.stringify(this.harData));
    }

    /**
     * 导出HAR文件
     */
    async exportHar(filename = null) {
        try {
            const harData = this.getHarData();

            // 创建HAR文件内容（已经是标准HAR格式）
            const harContent = JSON.stringify(harData, null, 2);

            // 创建Blob，明确设置为HAR格式
            const blob = new Blob([harContent], {
                type: 'application/har+json;charset=utf-8'
            });

            // 下载文件
            const fileReader = new FileReader();
            fileReader.onload = function () {
                chrome.runtime.sendMessage({
                    action: "downloadFile",
                    data: {
                        dataUrl: fileReader.result,
                        filename: filename
                    }
                });
            };
            fileReader.readAsDataURL(blob);
        } catch (error) {
            console.error('下载HAR文件失败:', error);
            throw error;
        } finally {

        }
    }

    /**
     * 清空HAR数据
     */
    clearData() {
        this.harData.log.entries = [];
        this.harData.log.pages = [];
        this.requestIdMap.clear();
        this.currentPage = null;
        this.startTime = null;
    }

    /**
     * 获取录制统计信息
     */
    getStats() {
        const entries = this.harData.log.entries;
        const requests = entries.length;
        const successRequests = entries.filter(e => e.response.status >= 200 && e.response.status < 400).length;
        const errorRequests = requests - successRequests;

        const methods = {};
        const domains = {};

        entries.forEach(entry => {
            methods[entry.request.method] = (methods[entry.request.method] || 0) + 1;

            try {
                const url = new URL(entry.request.url);
                domains[url.hostname] = (domains[url.hostname] || 0) + 1;
            } catch (error) {
                // 忽略无效URL
            }
        });

        return {
            totalRequests: requests,
            successRequests,
            errorRequests,
            methods,
            domains,
            isRecording: this.isRecording,
            startTime: this.startTime
        };
    }
}

// 导出到全局作用域
window.HARRecorder = HARRecorder;