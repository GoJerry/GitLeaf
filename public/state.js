import { api } from './ui.js';

export const S = {
  projects: [],
  active: '',
  progress: [],
  settings: {},
  appVersion: '',
  version: '',
  view: 'changes',
  busy: false,
  status: null,
  drafts: new Map(),
  path: '',
  mode: 'working',
  diffFull: false,
  query: '',
  filter: 'all',
  collapsed: new Set(),
  detail: null,
  history: {},
  branchData: null,
  historyRows: [],
  stashes: [],
  compare: null,
  get project() {
    return this.projects.find((p) => p.id === this.active);
  },
  get branch() {
    return this.status?.branch || (this.status ? '分离的 HEAD' : '');
  },
  get draft() {
    return this.drafts.get(this.active) || '';
  },
  set draft(value) {
    this.drafts.set(this.active, value);
  },
  get selected() {
    return (this.detail || this.status)?.files.find((f) => f.path === this.path);
  },
  get staged() {
    return this.status.files.filter((f) => f.staged);
  },
  get layout() {
    return this.settings.layout || (innerWidth < 930 ? 'unified' : 'split');
  },
  get wrap() {
    return this.settings.wrap ?? innerWidth < 1170;
  },
};

// Set up by the app controller. Views can request transitions without importing each other.
export const A = {};
export const request = (name, data = {}, signal) => api(name, { id: S.active, ...data }, signal);
export const inspect = (kind, data) => request('inspect', { kind, data });
