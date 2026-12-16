export const DEFAULT_TIERS = [
  { id: 'S', label: 'S', color: '#ccff00' },
  { id: 'A', label: 'A', color: '#00e5ff' },
  { id: 'B', label: 'B', color: '#ffab00' },
  { id: 'C', label: 'C', color: '#b388ff' },
  { id: 'D', label: 'D', color: '#ff5252' }
];

export const EXTRA_TIER_COLORS = [
  '#ff4081',
  '#69f0ae',
  '#40c4ff',
  '#ffd740',
  '#ff6e40',
  '#e040fb',
  '#aeea00',
  '#90a4ae'
];

export const CATEGORIES = ['ALL', 'Games', 'Movies', 'TV Series', 'Other'];

export const appEl = document.getElementById('app');
export const headerControlsEl = document.getElementById('headerControls');
export const headerSubtitleEl = document.getElementById('headerSubtitle');
export const modalEl = document.getElementById('reviewModal');
export const modalContentEl = document.getElementById('modalContent');

export const state = {
  currentUser: null,
  currentProfile: null,
  activeListState: null,
  boardCardSize: localStorage.getItem('tl_card_size') || 'L',
  activeModalCleanup: null,
  lastMoveSnapshot: null,
};

export const feedState = {
  category: 'ALL',
  search: '',
  sort: 'newest'
};
