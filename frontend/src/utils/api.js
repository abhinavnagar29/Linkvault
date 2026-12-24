import axios from 'axios';

// Always this site's own address. Vite (dev) and vercel.json (production) forward /api to the backend,
// which keeps the login cookie first-party. Browsers increasingly block third-party cookies.
const api = axios.create({
    baseURL: '/api',
    headers: { 'X-Requested-With': 'linkvault' }, // the API refuses writes without it, and other sites cannot add it
});

// A sleeping free server can drop the first requests while it wakes. Only reads are repeated: sending an
// open or an upload twice could count twice.
api.interceptors.response.use(null, async (error) => {
    const { config: request, response } = error;
    const temporary = !response || [502, 503, 504].includes(response.status);
    if (request?.method !== 'get' || !temporary || (request.tries ?? 0) >= 4) throw error;
    request.tries = (request.tries ?? 0) + 1;
    await new Promise((resolve) => { setTimeout(resolve, 1500 * request.tries); });
    return api(request);
});
const data = (promise) => promise.then((res) => res.data);

export const errorMessage = (error, fallback = 'Something went wrong. Please try again.') =>
    error.response?.data?.error || (error.response ? fallback : 'Could not reach the server. Please try again.');

let config;
export const getConfig = () => {
    config ??= data(api.get('/config')).catch((error) => { config = undefined; throw error; });
    return config;
};

export const register = (email, password) => data(api.post('/auth/register', { email, password }));
export const login = (email, password) => data(api.post('/auth/login', { email, password }));
export const logout = () => data(api.post('/auth/logout'));
export const getCurrentUser = () => data(api.get('/auth/me'));
export const sendVerification = () => data(api.post('/auth/send-verification'));
export const verifyEmail = (token) => data(api.post('/auth/verify-email', { token }));
export const forgotPassword = (email) => data(api.post('/auth/forgot-password', { email }));
export const resetPassword = (token, newPassword) => data(api.post('/auth/reset-password', { token, newPassword }));

export const getProfile = () => data(api.get('/profile'));
export const updateEmail = (email, currentPassword) => data(api.put('/profile/email', { email, currentPassword }));
export const updatePassword = (currentPassword, newPassword) => data(api.put('/profile/password', { currentPassword, newPassword }));

export const endOtherSessions = () => data(api.delete('/profile/sessions'));

export const uploadContent = (fields) => data(api.postForm('/upload', fields));
export const getLinkInfo = (id) => data(api.get(`/content/${id}`));
export const openLink = (id, password) => data(api.post(`/content/${id}/open`, { password }));

export const getMyLinks = () => data(api.get('/links'));
export const claimLinks = (links) => data(api.put('/links/claim', { links }));
export const deleteLink = (id, manageToken) =>
    data(api.delete(`/links/${id}`, { headers: manageToken ? { 'x-manage-token': manageToken } : {} }));
export const getAccess = (id) => data(api.get(`/links/${id}/access`));
export const setRestricted = (id, restricted) => data(api.put(`/links/${id}/access`, { restricted }));
export const saveRecipient = (id, person) => data(api.post(`/links/${id}/recipients`, person));
export const removeRecipient = (id, recipientId) => data(api.delete(`/links/${id}/recipients/${recipientId}`));
export const setSearchable = (id, searchable) => data(api.put(`/links/${id}/searchable`, { searchable }));
export const askDocuments = (question) => data(api.post('/ask', { question }));
