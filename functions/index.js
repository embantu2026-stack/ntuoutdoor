// Firebase Cloud Functions 入口
//   relay           網站 API（上傳、查詢、管理）    https://asia-east1-<專案>.cloudfunctions.net/relay
//   onMarathonJob   有新的上傳 → 送到 iRunner
//   marathonTick    每 10 分鐘：保持 iRunner 登入、送出等待中的
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentCreated } = require('firebase-functions/v2/firestore');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { setGlobalOptions } = require('firebase-functions/v2');
const { createDb } = require('./lib/db');
const { cfg, createApp, sendJob, tick } = require('./lib/core');

setGlobalOptions({ region: 'asia-east1', memory: '256MiB' });

const db = createDb();

exports.relay = onRequest({ timeoutSeconds: 120, maxInstances: 5 }, createApp(db));

// 一次只跑一個，照順序送，避免同時送太多
exports.onMarathonJob = onDocumentCreated(
  { document: 'marathonJobs/{id}', maxInstances: 1, concurrency: 1, timeoutSeconds: 300 },
  async (event) => { await sendJob(db, event.params.id); },
);

exports.marathonTick = onSchedule(
  { schedule: `every ${cfg.keepAliveMinutes} minutes`, timeZone: 'Asia/Taipei', maxInstances: 1, timeoutSeconds: 540 },
  async () => { await tick(db); },
);
