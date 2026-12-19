// 資料層入口：有填 Firebase 設定就用 Firebase，沒有就用示範模式（localStorage）
import { firebaseConfig } from './config.js';

export const DEMO = !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('YOUR_');

const impl = DEMO ? await import('./store-demo.js') : await import('./store-firebase.js');

/**
 * store 介面
 *  onAuth(cb)                       登入狀態改變時呼叫 cb(user|null)
 *  signIn() / signOut()
 *  getIdToken()                     → 給 Cloud Functions（functions/）驗證身分用
 *  isAdmin(user)                    → boolean
 *  listAdmins() / addAdmin(email, name, byEmail) / removeAdmin(email)   （管理員）
 *  getApplication(uid)              → 申請資料 | null
 *  createApplication(user, data)
 *  updateApplication(uid, data)     申請人修改自己的資料
 *  listApplications()               （管理員）
 *  saveReview(uid, review, byEmail) （管理員）
 *  getSettings(name)                name = 'public' | 'private'
 *  saveSettings(name, data)         （管理員）
 *  listPosts() / savePost(post) / deletePost(id)
 */
export const store = impl.store;
