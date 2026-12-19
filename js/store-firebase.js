import { firebaseConfig } from './config.js';

const V = '11.0.2';
const B = `https://www.gstatic.com/firebasejs/${V}`;
const { initializeApp } = await import(`${B}/firebase-app.js`);
const A = await import(`${B}/firebase-auth.js`);
const F = await import(`${B}/firebase-firestore.js`);

const app = initializeApp(firebaseConfig);
const auth = A.getAuth(app);
auth.languageCode = 'zh-TW';
const db = F.getFirestore(app);
const provider = new A.GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const mapUser = (u) =>
  u && { uid: u.uid, email: u.email || '', displayName: u.displayName || '', photoURL: u.photoURL || '' };

export const store = {
  onAuth(cb) {
    return A.onAuthStateChanged(auth, (u) => cb(mapUser(u)));
  },
  async signIn() {
    await A.signInWithPopup(auth, provider);
  },
  signOut() {
    return A.signOut(auth);
  },
  // 呼叫 Cloud Functions（functions/）時，用來證明登入身分
  async getIdToken() {
    return auth.currentUser ? auth.currentUser.getIdToken() : null;
  },
  async isAdmin(user) {
    if (!user) return false;
    try {
      const s = await F.getDoc(F.doc(db, 'admins', user.email));
      return s.exists();
    } catch {
      return false;
    }
  },

  async listAdmins() {
    const qs = await F.getDocs(F.collection(db, 'admins'));
    return qs.docs.map((d) => ({ email: d.id, ...d.data() }));
  },
  async addAdmin(email, name, byEmail) {
    await F.setDoc(F.doc(db, 'admins', email), { name, addedBy: byEmail, addedAt: F.serverTimestamp() });
  },
  async removeAdmin(email) {
    await F.deleteDoc(F.doc(db, 'admins', email));
  },

  async getApplication(uid) {
    const s = await F.getDoc(F.doc(db, 'applications', uid));
    return s.exists() ? { id: s.id, ...s.data() } : null;
  },
  async createApplication(user, data) {
    await F.setDoc(F.doc(db, 'applications', user.uid), {
      ...data,
      uid: user.uid,
      email: user.email,
      createdAt: F.serverTimestamp(),
      updatedAt: F.serverTimestamp(),
    });
  },
  async updateApplication(uid, data) {
    await F.updateDoc(F.doc(db, 'applications', uid), { ...data, updatedAt: F.serverTimestamp() });
  },
  async listApplications() {
    const qs = await F.getDocs(F.collection(db, 'applications'));
    return qs.docs.map((d) => ({ id: d.id, ...d.data() }));
  },
  async saveReview(uid, review, byEmail) {
    await F.updateDoc(F.doc(db, 'applications', uid), {
      review: { ...review, reviewedAt: F.serverTimestamp(), reviewedBy: byEmail },
    });
  },

  async getSettings(name) {
    try {
      const s = await F.getDoc(F.doc(db, 'settings', name));
      return s.exists() ? s.data() : null;
    } catch {
      return null;
    }
  },
  async saveSettings(name, data) {
    await F.setDoc(F.doc(db, 'settings', name), data);
  },

  async listPosts() {
    const qs = await F.getDocs(F.collection(db, 'posts'));
    return qs.docs.map((d) => ({ id: d.id, ...d.data() }));
  },
  async savePost(post) {
    const { id, ...data } = post;
    data.updatedAt = F.serverTimestamp();
    if (id) await F.setDoc(F.doc(db, 'posts', id), data, { merge: true });
    else await F.addDoc(F.collection(db, 'posts'), { ...data, createdAt: F.serverTimestamp() });
  },
  async deletePost(id) {
    await F.deleteDoc(F.doc(db, 'posts', id));
  },
};
