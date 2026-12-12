const $ = (id) => document.getElementById(id);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
function duration(seconds) {
  const value = Math.max(0, Number(seconds) || 0);
  const days = Math.floor(value / 86400);
  const hours = Math.floor((value % 86400) / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  return [days && `${days}d`, `${hours}h`, `${minutes}m`].filter(Boolean).join(' ');
}
function categoryHref(category) {
  return `/dashboard/?category=${encodeURIComponent(category)}`;
}
async function updateDashboard() {
  try {
    const [statusResponse, catalogResponse] = await Promise.all([
      fetch('/status', { headers: { accept: 'application/json' } }),
      fetch('/api/catalog', { headers: { accept: 'application/json' } }),
    ]);
    const [statusJson, catalogJson] = await Promise.all([statusResponse.json(), catalogResponse.json()]);
    if (!statusResponse.ok || !statusJson.success) throw new Error(statusJson.error?.message || 'Status request failed');

    const data = statusJson.result || {};
    const server = data.server || {};
    const endpoints = catalogJson?.success ? (catalogJson.result?.endpoints || []) : (data.endpoints || []);
    const categories = catalogJson?.success
      ? (catalogJson.result?.categories || [])
      : (data.categories || [...new Set(endpoints.map((endpoint) => endpoint.category).filter(Boolean))]);

    $('runtime').textContent = duration(server.uptime_seconds);
    $('memory').textContent = server.memory?.rss_mb != null ? `${server.memory.rss_mb} MB` : 'Not reported';
    $('totalRequests').textContent = Number(server.totalRequests || 0).toLocaleString();
    $('endpointCount').textContent = Number(data.endpoint_count ?? endpoints.length).toLocaleString();
    $('onlineCount').textContent = data.online_endpoints == null ? 'Unknown' : `${data.online_endpoints} / ${data.endpoint_count ?? endpoints.length}`;
    $('providerNote').textContent = `${Number(data.online_endpoints || 0)} reported online · status can change with upstream availability`;
    $('statusText').textContent = `API ${data.status || 'UNKNOWN'} · server ${server.status || 'UNKNOWN'}`;
    $('statusDot').className = `dot ${String(data.status || 'unknown').toLowerCase()}`;
    $('updated').textContent = `· updated ${new Date().toLocaleTimeString()}`;

    const sidebar = categories.map((category) => `<a href="${categoryHref(category)}">◦ <span>${esc(category)}</span></a>`).join('');
    $('sideCats').innerHTML = sidebar || '<span class="loading" style="padding:8px 28px">No categories registered</span>';
    const cards = categories.map((category) => {
      const count = endpoints.filter((endpoint) => endpoint.category === category).length;
      return `<a class="category-card" href="${categoryHref(category)}"><h3>${esc(category)}</h3><p>Explore registered ${esc(category.toLowerCase())} endpoints in the GHOST API.</p><small>${count} registered endpoint${count === 1 ? '' : 's'} · Browse →</small></a>`;
    }).join('');
    $('categoryGrid').innerHTML = cards || '<span class="loading">No API categories are currently registered.</span>';
  } catch (error) {
    $('statusText').textContent = `Live status unavailable${error?.message ? ` · ${error.message}` : ''}`;
    $('statusDot').className = 'dot offline';
    $('runtime').textContent = $('memory').textContent = $('totalRequests').textContent = 'Unavailable';
    $('endpointCount').textContent = $('onlineCount').textContent = 'Unknown';
  }
}
const sidebar = $('sidebar');
const overlay = $('overlay');
function closeSidebar() { sidebar.classList.remove('open'); overlay.classList.remove('active'); }
$('menuToggle').addEventListener('click', () => { sidebar.classList.add('open'); overlay.classList.add('active'); });
$('closeSidebar').addEventListener('click', closeSidebar);
overlay.addEventListener('click', closeSidebar);
sidebar.addEventListener('click', (event) => { if (event.target.closest('a')) closeSidebar(); });
updateDashboard();
setInterval(updateDashboard, 30000);
