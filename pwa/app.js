    document.addEventListener('DOMContentLoaded', () => {
            // Element variables...
            const body = document.body;
            const themeToggleBtn = document.getElementById('theme-toggle-btn');
            const modeIndicator = document.getElementById('modeIndicator');
            const playbackIndicator = document.getElementById('playbackIndicator');
            const checkIndicator = document.getElementById('checkIndicator');
            const sourceSelector = document.getElementById('sourceSelector');
            const sourceUrlInput = document.getElementById('sourceUrlInput');
            const proxyUrlInput = document.getElementById('proxyUrlInput');
            const saveSourceBtn = document.getElementById('saveSourceBtn');
            const deleteSourceBtn = document.getElementById('deleteSourceBtn');
            const loadListBtn = document.getElementById('loadListBtn');
            const playDirectBtn = document.getElementById('playDirectBtn');
            const localFileInput = document.getElementById('localFileInput');
            const searchInput = document.getElementById('searchInput');
            const channelListDiv = document.getElementById('channel-list');
            const videoElement = document.getElementById('videoPlayer');
            const checkAvailabilityBtn = document.getElementById('checkAvailabilityBtn');
            const exportBtn = document.getElementById('exportBtn');
            const filterAllBtn = document.getElementById('filterAllBtn');
            const filterAvailableBtn = document.getElementById('filterAvailableBtn');
            const filterUnavailableBtn = document.getElementById('filterUnavailableBtn');
            const playlistDiv = document.getElementById('playlist');
            const playlistToggleBtn = document.getElementById('playlist-toggle');
            const loader = document.querySelector('.loader');

            // State variables...
            const STORAGE_KEY_SOURCES = 'iptv_custom_sources_v2';
            const STORAGE_KEY_THEME = 'iptv_theme_v1';
            const MAX_RETRIES = 10;
            const DEFAULT_SOURCES = [
                { name: 'Guovin (主力)', url: 'https://cdn.jsdmirror.com/gh/Guovin/iptv-api@gd/output/result.m3u' },
                { name: 'iptv-org (国际)', url: 'https://cdn.jsdmirror.com/gh/iptv-org/iptv@gh-pages/index.m3u' },
                { name: 'AKTV', url: 'https://vercel-api-proxy-taupe-chi.vercel.app/https/aktv.space/live.m3u' },
                { name: 'Moexin(NSFW)', url: 'https://cdn.jsdmirror.com/gh/Moexin/IPTV@main/IPTV.m3u' },
                { name: 'Rivens7', url: 'https://cdn.jsdmirror.com/gh/Rivens7/Livelist@main/IPTV.m3u' },
            ];
            let hls = null, flvPlayer = null, currentActiveChannel = null, allChannels = [];
            let currentPlayingUrl = null, isCurrentStreamLive = false, retryCount = 0;
            let isChecking = false;
            let currentFilter = 'all'; 
            let cancellationToken = { cancelled: false };
            let userPaused = false;
            let stallTimer = null;

            function updateModeStatus(text, color = '#6c757d') { modeIndicator.textContent = text; modeIndicator.style.backgroundColor = color; }
            function updateCheckStatus(text, color = '#6c757d') { checkIndicator.textContent = text; checkIndicator.style.backgroundColor = color; }
            function updatePlaybackStatus(text, color = '#6c757d') { playbackIndicator.textContent = text; playbackIndicator.style.backgroundColor = color; }

            function getProxyPrefix() { let p = proxyUrlInput.value.trim(); if (p && !p.endsWith('/')) { p += ''; } return p; }
            
            function buildProxiedUrl(targetUrl, proxyPrefix) {
                if (!proxyPrefix || !targetUrl.startsWith('http')) {
                    return targetUrl;
                }
                return proxyPrefix + encodeURIComponent(targetUrl);
            }

            function clearPlaylist() { 
                allChannels = []; currentFilter = 'all'; updateFilterButtons(); searchInput.value = '';
                const statusMessage = '<div class="status-message">请选择源, 或加载本地文件</div>';
                channelListDiv.innerHTML = statusMessage; 
                const newLoader = document.createElement('div'); newLoader.className = 'loader';
                channelListDiv.prepend(newLoader);
                if(currentActiveChannel) { currentActiveChannel.classList.remove('active'); currentActiveChannel=null; }
            };
            function getCustomSources() { try { return JSON.parse(localStorage.getItem(STORAGE_KEY_SOURCES)) || []; } catch (e) { return []; } }
            function saveCustomSources(sources) { localStorage.setItem(STORAGE_KEY_SOURCES, JSON.stringify(sources)); }
            function debounce(func, wait) { let timeout; return function(...args) { clearTimeout(timeout); timeout = setTimeout(() => func.apply(this, args), wait); }; }

            // --- MODIFIED CODE START ---
            function playChannel(url) {
                if (currentPlayingUrl !== url) { retryCount = 0; }
                currentPlayingUrl = url; 
                isCurrentStreamLive = false;
                userPaused = false;
                
                if (stallTimer) clearTimeout(stallTimer);
                
                // Detach and destroy previous players
                if (hls) { hls.destroy(); hls = null; }
                if (flvPlayer) { flvPlayer.destroy(); flvPlayer = null; }
                // For native playback, setting a new src is enough, but ensure we clear it if the previous was native
                videoElement.src = '';
                videoElement.removeAttribute('src');

                const streamUrl = buildProxiedUrl(url, getProxyPrefix());
                updatePlaybackStatus('连接中', 'var(--primary-color)');
                console.log(`Attempting to play: ${streamUrl}`);
                
                const lcUrl = streamUrl.toLowerCase();
                if (lcUrl.endsWith('.m3u8') || lcUrl.includes('.m3u8?')) {
                    playHls(streamUrl);
                } else if (lcUrl.endsWith('.flv') || lcUrl.includes('.flv?')) {
                    playFlv(streamUrl);
                } else if (lcUrl.endsWith('.mp4') || lcUrl.includes('.mp4?') ||
                           lcUrl.endsWith('.webm') || lcUrl.includes('.webm?') ||
                           lcUrl.endsWith('.mkv') || lcUrl.includes('.mkv?') ||
                           lcUrl.endsWith('.mov') || lcUrl.includes('.mov?') ||
                           lcUrl.endsWith('.ogg') || lcUrl.includes('.ogg?')) {
                    playNative(streamUrl);
                } else {
                    // Default fallback for streams without a clear extension (common in IPTV)
                    playHls(streamUrl);
                }
                
                if (window.innerWidth <= 768) { 
                    playlistDiv.classList.remove('open'); 
                    playlistToggleBtn.innerHTML = '<i class="fa-solid fa-list-ul"></i>'; 
                }
            }
            // --- MODIFIED CODE END ---

            // --- NEW FUNCTION START ---
            function playNative(streamUrl) {
                isCurrentStreamLive = false; // Regular files are not live streams
                videoElement.src = streamUrl;
                videoElement.load();
                videoElement.play().catch(e => {
                    console.error("Autoplay was prevented for native video:", e);
                    updatePlaybackStatus('需要用户交互', 'var(--warning-color)');
                });
            }
            // --- NEW FUNCTION END ---
            
            function playFlv(streamUrl) {
                isCurrentStreamLive = true;
                if (flvjs.isSupported()) {
                    flvPlayer = flvjs.createPlayer({
                        type: 'flv',
                        isLive: true,
                        url: streamUrl,
                        config: {
                            enableStashBuffer: true,
                            stashInitialSize: 2048,
                            autoCleanupSourceBuffer: true
                        }
                    });
                    flvPlayer.attachMediaElement(videoElement);
                    flvPlayer.load();
                    flvPlayer.play().catch(e => console.error("Autoplay prevented:", e));

                    flvPlayer.on(flvjs.Events.ERROR, (errorType, errorDetail) => {
                        if (!isCurrentStreamLive || userPaused) return;
                        console.error(`FLV.js Error: ${errorType}. Details: ${errorDetail}. Reconnecting...`);
                        if (flvPlayer) { flvPlayer.destroy(); flvPlayer = null; }

                        if (retryCount < MAX_RETRIES) {
                            retryCount++;
                            const delay = Math.min(Math.pow(2, retryCount) * 200, 5000);
                            updatePlaybackStatus(`错误, 重试 ${retryCount}`, 'orange');
                            setTimeout(() => {
                                if (currentPlayingUrl === streamUrl && !userPaused) {
                                    updatePlaybackStatus('重连中', 'var(--primary-color)');
                                    playChannel(currentPlayingUrl);
                                }
                            }, delay);
                        } else {
                            updatePlaybackStatus('重连失败', 'var(--danger-color)');
                        }
                    });
                } else {
                    alert('您的浏览器不支持 FLV 播放。');
                }
            }
            
            function playHls(streamUrl) {
                if (Hls.isSupported()) {
                    const hlsConfig = { manifestLoadingMaxRetry: 0, fragLoadingMaxRetry: 0, manifestLoadingTimeOut: 10000, fragLoadingTimeOut: 15000, maxBufferLength: 60, maxBufferSize: 60 * 1000 * 1000, backBufferLength: 90, maxBufferHole: 20, };
                    hls = new Hls(hlsConfig);
                    hls.loadSource(streamUrl);
                    hls.attachMedia(videoElement);
                    hls.on(Hls.Events.MANIFEST_PARSED, (event, data) => { isCurrentStreamLive = data.details.live; videoElement.play().catch(e => {}); });
                    hls.on(Hls.Events.ERROR, (event, data) => {
                        if (data.fatal) {
                            switch (data.type) {
                                case Hls.ErrorTypes.NETWORK_ERROR:
                                    if (retryCount < MAX_RETRIES) {
                                        retryCount++;
                                        const delay = Math.min(Math.pow(2, retryCount) * 100 + Math.random() * 100, 2000);
                                        updatePlaybackStatus(`错误, 重试${retryCount}`, 'orange');
                                        setTimeout(() => {
                                            if (hls && !userPaused) {
                                                updatePlaybackStatus('重连中', 'var(--primary-color)');
                                                hls.startLoad();
                                            }
                                        }, delay);
                                    } else if (!userPaused) {
                                        updatePlaybackStatus('重连失败', 'var(--danger-color)');
                                        playChannel(streamUrl);
                                    }
                                    break;
                                case Hls.ErrorTypes.MEDIA_ERROR:
                                    if (!userPaused) hls.recoverMediaError();
                                    break;
                                default:
                                    updatePlaybackStatus('播放失败', 'var(--danger-color)');
                                    if(hls) hls.destroy();
                                    break;
                            }
                        }
                    });
                } else if (videoElement.canPlayType('application/vnd.apple.mpegurl')) {
                    isCurrentStreamLive = true;
                    videoElement.src = streamUrl;
                    videoElement.addEventListener('loadedmetadata', () => videoElement.play().catch(e => {}));
                } else {
                    alert('您的浏览器不支持 HLS 或 TS 播放。');
                }
            }
            
            function renderPlaylist(channelsToRender) {
                const loader = channelListDiv.querySelector('.loader');
                if (loader) loader.style.display = 'none';
                
                Array.from(channelListDiv.children).forEach(child => { if (child.classList.contains('channel-item') || child.classList.contains('status-message')) { channelListDiv.removeChild(child); } });

                if (channelsToRender.length === 0) { channelListDiv.insertAdjacentHTML('beforeend', '<div class="status-message">无匹配频道</div>'); return; }
                const fragment = document.createDocumentFragment();
                channelsToRender.forEach(channel => {
                    const channelDiv = document.createElement('div'); channelDiv.className = 'channel-item';
                    const channelNameSpan = document.createElement('span'); channelNameSpan.className = 'channel-name'; channelNameSpan.textContent = channel.name || '未知频道'; channelNameSpan.title = channel.name;
                    const channelStatusSpan = document.createElement('span'); channelStatusSpan.className = 'channel-status';
                    switch(channel.status) {
                        case 'available': channelStatusSpan.textContent = '可用'; channelStatusSpan.classList.add('status-available'); break;
                        case 'unavailable': channelStatusSpan.textContent = '无效'; channelStatusSpan.classList.add('status-unavailable'); break;
                        case 'checking': channelStatusSpan.textContent = '检测中'; channelStatusSpan.classList.add('status-checking'); break;
                    }
                    channelDiv.appendChild(channelNameSpan);
                    if (channel.status !== 'unchecked') { channelDiv.appendChild(channelStatusSpan); }
                    channelDiv.dataset.url = channel.url;
                    channelDiv.addEventListener('click', () => {
                        playChannel(channel.url);
                        if (currentActiveChannel) { currentActiveChannel.classList.remove('active'); }
                        channelDiv.classList.add('active'); currentActiveChannel = channelDiv;
                        channelDiv.scrollIntoView({ behavior: "smooth", block: "nearest" });
                    });
                    fragment.appendChild(channelDiv);
                });
                channelListDiv.appendChild(fragment);
            }

            function updateChannelDisplay() { let channelsToDisplay = allChannels; if (currentFilter !== 'all') { channelsToDisplay = channelsToDisplay.filter(c => c.status === currentFilter); } const searchText = searchInput.value.toLowerCase().trim(); if (searchText) { channelsToDisplay = channelsToDisplay.filter(c => c.name.toLowerCase().includes(searchText)); } renderPlaylist(channelsToDisplay); }
            async function loadM3UFromUrl() { const url = sourceUrlInput.value.trim(); if (!url) { alert('请选择或输入 M3U 列表的 URL'); return; } clearPlaylist(); updateModeStatus('URL列表模式', '#17a2b8'); const loader = channelListDiv.querySelector('.loader'); if (loader) loader.style.display = 'block'; channelListDiv.querySelector('.status-message')?.remove(); const proxyPrefix = getProxyPrefix(); const fetchUrl = buildProxiedUrl(url, proxyPrefix); try { const response = await fetch(fetchUrl); if (!response.ok) { throw new Error(`HTTP 错误! 状态: ${response.status}`); } const m3uText = await response.text(); processM3UContent(m3uText); } catch (error) { updateModeStatus('加载失败', '#dc3545'); if (loader) loader.style.display = 'none'; channelListDiv.insertAdjacentHTML('beforeend', `<div class="status-message" style="color: red;">加载失败: ${error.message}</div>`); } }
            function processM3UContent(m3uText) { allChannels = parseM3U(m3uText); if (allChannels.length === 0) { const loader = channelListDiv.querySelector('.loader'); if (loader) loader.style.display = 'none'; channelListDiv.insertAdjacentHTML('beforeend','<div class="status-message">未找到有效频道。</div>'); return; } updateChannelDisplay(); }
            function parseM3U(m3uText) { const lines = m3uText.split('\n'); const channels = []; let currentChannel = {}; const extinfRegex = /#EXTINF:.*,(.+)/; for (const line of lines) { const trimmedLine = line.trim(); if (trimmedLine.startsWith('#EXTINF:')) { const match = trimmedLine.match(extinfRegex); if (match && match[1]) { currentChannel = { name: match[1].trim(), status: 'unchecked' }; } } else if (trimmedLine && !trimmedLine.startsWith('#')) { if (currentChannel.name) { currentChannel.url = trimmedLine; channels.push(currentChannel); currentChannel = {}; } } } return channels; }
            function toggleCheckAvailability() { if (isChecking) { cancellationToken.cancelled = true; updateCheckStatus('正在停止...', 'var(--warning-color)'); checkAvailabilityBtn.disabled = true; } else { checkChannelAvailability(); } }
            async function checkChannelAvailability() { if (allChannels.length === 0) { alert('频道列表为空，无法检测。'); return; } isChecking = true; cancellationToken = { cancelled: false }; checkAvailabilityBtn.innerHTML = '<i class="fa-solid fa-stop"></i><span class="btn-text">停止</span>'; checkAvailabilityBtn.style.backgroundColor = 'var(--danger-color)'; const proxyPrefix = getProxyPrefix(); const totalChannels = allChannels.length; let checkedCount = 0; const CONCURRENCY_LIMIT = 10; const channelsToCheck = [...allChannels]; const worker = async () => { while (channelsToCheck.length > 0) { if (cancellationToken.cancelled) { break; } const channel = channelsToCheck.shift(); if (!channel) { break; } channel.status = 'checking'; updateChannelDisplay(); const controller = new AbortController(); const timeoutId = setTimeout(() => controller.abort(), 5000); try { let urlToCheck = channel.url; if (channel.url.toLowerCase().includes('.m3u')) { const masterUrl = buildProxiedUrl(channel.url, proxyPrefix); const response = await fetch(masterUrl, { signal: controller.signal, mode: 'cors' }); if (!response.ok) throw new Error(`Master M3U fetch failed: ${response.status}`); const m3uText = await response.text(); const firstStreamLine = m3uText.split('\n').find(line => line.trim() && !line.trim().startsWith('#')); if (firstStreamLine) { urlToCheck = new URL(firstStreamLine, channel.url).href; } else { throw new Error('Master M3U has no stream URLs'); } } const finalCheckUrl = buildProxiedUrl(urlToCheck, proxyPrefix); const finalResponse = await fetch(finalCheckUrl, { signal: controller.signal, mode: 'cors' }); channel.status = finalResponse.ok ? 'available' : 'unavailable'; } catch (error) { channel.status = 'unavailable'; } finally { clearTimeout(timeoutId); checkedCount++; if (!cancellationToken.cancelled) { updateCheckStatus(`检测中 (${checkedCount}/${totalChannels})`, 'orange'); } updateChannelDisplay(); } } }; const workerPromises = Array.from({ length: CONCURRENCY_LIMIT }, () => worker()); await Promise.all(workerPromises); isChecking = false; checkAvailabilityBtn.disabled = false; checkAvailabilityBtn.innerHTML = '<i class="fa-solid fa-check-double"></i><span class="btn-text">检测</span>'; checkAvailabilityBtn.style.backgroundColor = '#6f42c1'; if (cancellationToken.cancelled) { updateCheckStatus('检测已停止', 'var(--warning-color)'); } else { updateCheckStatus('检测完成', 'var(--success-color)'); } updateChannelDisplay(); }
            function handleExport() { if (allChannels.length === 0) { alert('频道列表为空，无法导出。'); return; } const choice = prompt("请选择导出类型:\n1. 导出全部频道\n2. 仅导出可用频道", "2"); if (choice === null) { return; } let channelsToExport, filename; if (choice === '1') { channelsToExport = allChannels; filename = 'playlist_all.m3u'; } else if (choice === '2') { channelsToExport = allChannels.filter(c => c.status === 'available'); filename = 'playlist_available.m3u'; if (channelsToExport.length === 0) { alert('没有可用的频道可以导出。请先运行检测。'); return; } } else { alert('无效的选择。'); return; } const m3uContent = generateM3UContent(channelsToExport); downloadM3UFile(m3uContent, filename); }
            function generateM3UContent(channels) { let content = '#EXTM3U\n'; channels.forEach(channel => { content += `#EXTINF:-1,${channel.name}\n`; content += `${channel.url}\n`; }); return content; }
            function downloadM3UFile(content, filename) { const blob = new Blob([content], { type: 'audio/mpegurl;charset=utf-8' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.style.display = 'none'; a.href = url; a.download = filename; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url); }
            function updateFilterButtons() { document.querySelectorAll('.filter-btn').forEach(btn => btn.classList.remove('active')); if (currentFilter === 'all') filterAllBtn.classList.add('active'); if (currentFilter === 'available') filterAvailableBtn.classList.add('active'); if (currentFilter === 'unavailable') filterUnavailableBtn.classList.add('active'); }
            function handleFilterChange(newFilter) { currentFilter = newFilter; updateFilterButtons(); updateChannelDisplay(); }
            function handleDirectPlay() { const url = sourceUrlInput.value.trim(); if (!url) { alert('请输入要直接播放的流 URL'); return; } clearPlaylist(); updateModeStatus('直接播放', 'var(--warning-color)'); playChannel(url); }
            function handleFileSelect(e) { const f = e.target.files[0]; if (!f) return; clearPlaylist(); updateModeStatus('本地文件', 'var(--success-color)'); const loader = channelListDiv.querySelector('.loader'); if (loader) loader.style.display = 'block'; channelListDiv.querySelector('.status-message')?.remove(); const r = new FileReader(); r.onload = (ev) => processM3UContent(ev.target.result); r.readAsText(f); e.target.value = ''; }
            function handleSearch() { updateChannelDisplay(); }
            function handleSourceSelect() { const selectedOption = sourceSelector.options[sourceSelector.selectedIndex]; sourceUrlInput.value = sourceSelector.value; deleteSourceBtn.disabled = !selectedOption.dataset.custom; }
            function populateSourceSelector() { const customSources = getCustomSources(); const currentVal = sourceSelector.value; sourceSelector.innerHTML = ''; const defaultGroup = document.createElement('optgroup'); defaultGroup.label = '默认源'; DEFAULT_SOURCES.forEach(source => { const o = document.createElement('option'); o.value = source.url; o.textContent = source.name; defaultGroup.appendChild(o); }); sourceSelector.appendChild(defaultGroup); if (customSources.length > 0) { const customGroup = document.createElement('optgroup'); customGroup.label = '自定义源'; customSources.forEach(source => { const o = document.createElement('option'); o.value = source.url; o.textContent = source.name; o.dataset.custom = 'true'; customGroup.appendChild(o); }); sourceSelector.appendChild(customGroup); } sourceSelector.value = currentVal || DEFAULT_SOURCES[0].url; handleSourceSelect(); }
            function saveCustomSource() { const url = sourceUrlInput.value.trim(); if (!url) { alert('URL 不能为空'); return; } const name = prompt('请输入此源的名称:', '我的自定义源'); if (!name) return; const sources = getCustomSources(); if (sources.some(s => s.url === url)) { alert('此 URL 已存在'); return; } sources.push({ name, url }); saveCustomSources(sources); populateSourceSelector(); sourceSelector.value = url; handleSourceSelect(); alert('源已保存!'); }
            function deleteCustomSource() { const urlToDelete = sourceSelector.value; if (!confirm(`确定要删除源 "${sourceSelector.options[sourceSelector.selectedIndex].textContent}" 吗?`)) return; let sources = getCustomSources(); sources = sources.filter(s => s.url !== urlToDelete); saveCustomSources(sources); populateSourceSelector(); alert('源已删除!'); }
            function handlePlaylistToggle() { playlistDiv.classList.toggle('open'); this.innerHTML = playlistDiv.classList.contains('open') ? '<i class="fa-solid fa-xmark"></i>' : '<i class="fa-solid fa-list-ul"></i>'; }

            function applyTheme(theme) {
                body.dataset.theme = theme;
                themeToggleBtn.innerHTML = theme === 'dark' ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
                localStorage.setItem(STORAGE_KEY_THEME, theme);
            }
            function toggleTheme() {
                const currentTheme = body.dataset.theme === 'dark' ? 'light' : 'dark';
                applyTheme(currentTheme);
            }

            function initialize() {
                videoElement.addEventListener('play', () => { 
                    userPaused = false; 
                });
                
                videoElement.addEventListener('playing', () => {
                    userPaused = false;
                    if (stallTimer) clearTimeout(stallTimer);
                    updatePlaybackStatus('播放中', 'var(--success-color)');
                    retryCount = 0;
                });
                
                videoElement.addEventListener('pause', () => {
                    userPaused = true;
                    if (stallTimer) clearTimeout(stallTimer);
                    if (!videoElement.ended) {
                        updatePlaybackStatus('已暂停', 'var(--text-muted)');
                    }
                });

                videoElement.addEventListener('waiting', () => {
                    updatePlaybackStatus('缓冲中', 'orange');
                    if (userPaused) return; 

                    if (stallTimer) clearTimeout(stallTimer); 
                    stallTimer = setTimeout(() => {
                        if (userPaused) return; 
                        console.log('Playback stalled for too long. Forcing reconnect...');
                        updatePlaybackStatus('停滞, 重连', 'orange');
                        playChannel(currentPlayingUrl);
                    }, 8000); 
                });
                
                videoElement.addEventListener('ended', () => {
                    if (isCurrentStreamLive && currentPlayingUrl && !userPaused) {
                        console.log('Live stream ended unexpectedly. Retrying...');
                        updatePlaybackStatus('直播中断, 重连', 'orange');
                        playChannel(currentPlayingUrl);
                    } else if (!isCurrentStreamLive) {
                        updatePlaybackStatus('已结束', '#6c757d');
                    }
                });
                
                sourceSelector.addEventListener('change', handleSourceSelect);
                saveSourceBtn.addEventListener('click', saveCustomSource);
                deleteSourceBtn.addEventListener('click', deleteCustomSource);
                loadListBtn.addEventListener('click', loadM3UFromUrl);
                playDirectBtn.addEventListener('click', handleDirectPlay);
                localFileInput.addEventListener('change', handleFileSelect);
                searchInput.addEventListener('input', debounce(handleSearch, 300));
                checkAvailabilityBtn.addEventListener('click', toggleCheckAvailability);
                exportBtn.addEventListener('click', handleExport);
                filterAllBtn.addEventListener('click', () => handleFilterChange('all'));
                filterAvailableBtn.addEventListener('click', () => handleFilterChange('available'));
                filterUnavailableBtn.addEventListener('click', () => handleFilterChange('unavailable'));
                playlistToggleBtn.addEventListener('click', handlePlaylistToggle);
                themeToggleBtn.addEventListener('click', toggleTheme);
                
                populateSourceSelector();
                
                updateModeStatus('未加载', '#6c757d');
                updatePlaybackStatus('待机', '#6c757d');
                updateCheckStatus('未检测', '#6c757d');

                const savedTheme = localStorage.getItem(STORAGE_KEY_THEME) || 'dark';
                applyTheme(savedTheme);

                tippy('[data-tippy-content]', { animation: 'scale-subtle', theme: 'translucent',placement: 'bottom' });
            }

            initialize();
        });
