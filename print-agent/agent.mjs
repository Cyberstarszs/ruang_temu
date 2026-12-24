import net from 'net';
import os from 'os';

const API_URL = (process.env.API_URL || 'https://ruangtemu.cc').replace(/\/+$/, '');
let agentToken = (process.env.AGENT_TOKEN || '').trim();
const STATION = ['ALL', 'BAR', 'KITCHEN'].includes((process.env.STATION || 'ALL').toUpperCase())
  ? (process.env.STATION || 'ALL').toUpperCase()
  : 'ALL';
const AGENT_NAME = (process.env.AGENT_NAME || `NodeBridge-${os.hostname()}`).slice(0, 60);
const WAIT_MS = 15000;
const TCP_TIMEOUT_MS = 3500;
const WORKER_STATIONS = STATION === 'ALL' ? ['BAR', 'KITCHEN', 'CASHIER'] : [STATION];

if (!agentToken) {
  console.error('[PrintAgent] ERROR: AGENT_TOKEN wajib diisi!');
  console.error('Contoh: API_URL=https://ruangtemu.cc AGENT_TOKEN=xxxx node agent.mjs');
  process.exit(1);
}

function sendRawTcp(ip, port, buffer) {
  return new Promise((resolve) => {
    const client = new net.Socket();
    let settled = false;

    const finish = (ok, errMsg = '', destroy = true) => {
      if (settled) return;
      settled = true;
      if (destroy) client.destroy();
      resolve({ ok, errMsg });
    };

    client.setTimeout(TCP_TIMEOUT_MS);
    client.connect(port, ip, () => {
      client.write(buffer, (error) => {
        if (error) return finish(false, error.message);
        client.end();
        finish(true, '', false);
      });
    });

    client.on('error', (err) => {
      finish(false, err?.message || `Gagal terhubung ke ${ip}:${port}`);
    });

    client.on('timeout', () => {
      finish(false, `Koneksi ke ${ip}:${port} timed out`);
    });
  });
}

async function sendAck(jobId, success, errorMessage, isTest, station, agentName) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${API_URL}/api/v1/print/agent/ack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Agent-Token': agentToken,
          'X-Agent-Name': agentName,
        },
        body: JSON.stringify({
          jobId,
          success,
          errorMessage: errorMessage || undefined,
          isTest: Boolean(isTest),
          station,
          agentName,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return;
    } catch (err) {
      if (attempt === 2) {
        console.error(`[PrintAgent] Gagal kirim ACK untuk ${jobId} setelah 3 percobaan:`, err?.message || err);
      } else {
        await sleep((attempt + 1) * 1000);
      }
    }
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function workerLoop(workerId, station) {
  let backoffMs = 1500;
  const workerAgentName = `${AGENT_NAME}-${station}`.slice(0, 60);

  while (true) {
    try {
      const pullUrl = `${API_URL}/api/v1/print/agent/pull?station=${encodeURIComponent(station)}&waitMs=${WAIT_MS}&agentName=${encodeURIComponent(workerAgentName)}`;
      const res = await fetch(pullUrl, {
        method: 'GET',
        headers: {
          'X-Agent-Token': agentToken,
          'X-Agent-Name': workerAgentName,
        },
        signal: AbortSignal.timeout(WAIT_MS + 7000),
      });

      if (res.status === 401) {
        const refreshed = await refreshAgentToken();
        if (!refreshed) {
          console.error('[PrintAgent] Token ditolak (401 Unauthorized). Token baru belum dapat diambil.');
          await sleep(10000);
        }
        continue;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json();
      backoffMs = 1500;

      if (data?.hasJob && data?.job) {
        const { jobId, docType, targetIp, targetPort, payloadBase64, isTest } = data.job;
        console.log(`[PrintAgent] worker-${workerId} menerima tiket ${docType} (${jobId}) -> ${targetIp}:${targetPort}`);

        const rawBuffer = Buffer.from(payloadBase64 || '', 'base64');
        const tcpRes = await sendRawTcp(targetIp, Number(targetPort) || 9100, rawBuffer);

        if (tcpRes.ok) {
          console.log(`[PrintAgent] worker-${workerId} OK -> ${targetIp}:${targetPort}`);
          await sendAck(jobId, true, '', isTest, station, workerAgentName);
        } else {
          console.error(`[PrintAgent] worker-${workerId} GAGAL -> ${targetIp}:${targetPort}: ${tcpRes.errMsg}`);
          await sendAck(jobId, false, tcpRes.errMsg, isTest, station, workerAgentName);
        }

        await sleep(150);
      }
    } catch (err) {
      console.warn(`[PrintAgent] worker-${workerId} koneksi terganggu (${err?.message || err}). Coba lagi dalam ${backoffMs}ms...`);
      await sleep(backoffMs);
      backoffMs = Math.min(backoffMs * 2, 15000);
    }
  }
}

async function refreshAgentToken() {
  try {
    const res = await fetch(`${API_URL}/api/v1/print/agent/token`, {
      headers: { 'X-Agent-Token': agentToken, 'X-Agent-Name': AGENT_NAME },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return false;
    const body = await res.json();
    const nextToken = body?.data?.token;
    if (typeof nextToken !== 'string' || !nextToken.trim()) return false;
    agentToken = nextToken.trim();
    console.log('[PrintAgent] Token berhasil disinkronkan otomatis.');
    return true;
  } catch (error) {
    console.warn('[PrintAgent] Gagal sinkron token:', error?.message || error);
    return false;
  }
}

console.log('====================================================');
console.log(`  RUANG TEMU PRINT BRIDGE AKTIF`);
console.log(`  Server  : ${API_URL}`);
console.log(`  Station : ${STATION}`);
console.log(`  Agent   : ${AGENT_NAME}`);
console.log(`  Workers : ${WORKER_STATIONS.join(', ')}`);
console.log('====================================================');

await Promise.all(WORKER_STATIONS.map((station, index) => workerLoop(index + 1, station)));
