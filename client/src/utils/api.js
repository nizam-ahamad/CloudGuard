import axios from 'axios';
import { API_BASE_URL } from '../config';

const api = axios.create({
  baseURL: `${API_BASE_URL}/api`,
  withCredentials: true,
});

const isExternalStorageUrl = (urlStr = '') => {
  const s = String(urlStr || '');
  return (
    s.includes('X-Amz-Signature') ||
    s.includes('X-Amz-Algorithm') ||
    s.includes('AWSAccessKeyId') ||
    s.includes('files.cloudguard.site') ||
    s.includes('backblazeb2.com') ||
    s.includes('amazonaws.com')
  );
};

api.interceptors.request.use((config) => {
  const fullUrl = config.baseURL && config.url && !/^https?:\/\//i.test(config.url)
    ? `${config.baseURL}${config.url}`
    : (config.url || '');
  if (isExternalStorageUrl(fullUrl)) {
    if (config.headers?.Authorization) delete config.headers.Authorization;
    if (config.headers?.authorization) delete config.headers.authorization;
    config.withCredentials = false;
    return config;
  }

  const token = localStorage.getItem('token') || sessionStorage.getItem('token');
  if (token && token !== 'null' && token !== 'undefined' && token !== 'cookie-session') {
    config.headers.Authorization = `Bearer ${token}`;
  } else if (config.headers?.Authorization) {
    delete config.headers.Authorization;
  }
  config.withCredentials = true;
  return config;
});

export default api;

