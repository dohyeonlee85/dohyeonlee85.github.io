// 구매자 페이지
(function () {
  const C = window.APP_CONFIG;
  const api = window.api;
  const $ = s => document.querySelector(s);
  const won = n => Number(n || 0).toLocaleString('ko-KR') + '원';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const phoneDash = p => (p.length === 11 ? `${p.slice(0, 3)}-${p.slice(3, 7)}-${p.slice(7)}` : p);
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* 저장 불가 환경 */ } },
  };

  const MAX_QTY = 10;  // 새상품 1인 최대 수량
  let products = [];  // 지금 보는 탭의 상품
  let site = [];  // 12/30 이 주소에서 주문할 수 있는 상품 전체 (장바구니·주문 기준, 탭과 무관)
  let liveOff = [];  // 12/30 접수 OFF일 때의 라이브 상품 (담아 둔 상품 '접수 시간 아님' 표시용)
  let allProducts = [];  // 서버가 준 전체
  let skew = 0;  // 12/19 서버 시각 - 휴대폰 시각
  let accepting = true;
  let showTabs = null;  // 관리자 노출 토글 (값 없으면 전부 노출)
  let notice = { text: '', ver: null };  // 주문 안내 (관리자 화면에서 수정)
  // 12/19 공구1·2·3 = 각각 단독 페이지 (/groupbuy·/groupbuy2·/groupbuy3, 탭 줄 없음). 0 = 라이브 페이지
  // 예전 주소 ?t=공구·?t=groupbuy·이벤트·얼리버드 = 공구1
  // 12/28 공구 전용 주소(config GB_HOST): 어떤 주소로 열어도 공구, 첫 화면(/) = 공구1·2·3을 카테고리로 모아 한 페이지 (/groupbuy2·3 = 같은 페이지의 그 카테고리 위치)
  const GB_SITE = !!C.GB_HOST && location.hostname.split('.').slice(0, -2).some(x => x === C.GB_HOST.split('.')[0] || x.startsWith(C.GB_HOST.split('.')[0] + '-'));
  const GB_PAGE = (() => {
    if (C.S01_HOST && location.hostname === C.S01_HOST) return 4;  // 12/29 shop01 주소 = 첫 화면이 shop01
    const s = location.pathname.replace(/^\/|\/$/g, '') || new URLSearchParams(location.search).get('t') || '';
    if (s === 'shop01') return 4;  // 12/29 shop01 = 묶음 4 (공구와 같은 구조, 상품·장바구니만 따로)
    const m = s.match(/^groupbuy([23])?$/);
    if (m) return Number(m[1] || 1);
    return ['공구', '이벤트', '얼리버드', 'event', 'earlybird'].includes(s) || GB_SITE ? 1 : 0;
  })();
  const S01 = GB_PAGE === 4;
  // 12/30 화면·주문 방식 통일: 라이브 주문 주소 = [라이브][바로배송][공구] 탭 + 장바구니 하나. 공구 전용 주소·shop01 = 탭 없음, 장바구니 따로
  const TABBED = !GB_SITE && !S01;
  const TABS = ['라이브', '전시', '공구'];
  const TAB_NAME = { 라이브: '라이브', 전시: '바로배송', 공구: '공구' };
  const TAB_PATH = { 라이브: '/live', 전시: '/2days', 공구: '/groupbuy' };
  let tab = !TABBED || GB_PAGE ? '공구' : /^\/2days\/?$/.test(location.pathname) || new URLSearchParams(location.search).get('t') === '2days' ? '전시' : '라이브';
  const CART_KEY = S01 ? 'cart_s01' : TABBED ? 'cart_all' : 'cart_gb';
  if (TABBED && !store.get(CART_KEY, null)) store.set(CART_KEY, Object.assign({}, ...['cart_v3', 'cart_gb1', 'cart_gb2', 'cart_gb3', 'cart_gb'].map(k => store.get(k, {}))));  // 예전 라이브·공구 장바구니 이어받기
  if (GB_SITE && !store.get(CART_KEY, null)) store.set(CART_KEY, Object.assign({}, ...[1, 2, 3].map(n => store.get('cart_gb' + n, {}))));  // 예전 공구별 장바구니 이어받기
  let cart = store.get(CART_KEY, {});   // 목록 상품 {"id" 또는 "id|사이즈|컬러": 수량}
  let reqs = !TABBED ? [] : store.get('reqs', []).filter(r => r.price != null);  // 직접 요청 = 라이브만   // 요청상품 {key, name, price}
  let promo = [];        // 쇼핑몰 홍보 [{pid, src, id, url, img}]
  const siteState = {};  // 사이트별 확인 결과: false = 쇼핑몰 OFF, Map = 목록 파일의 상품번호→사진 버전 (확인 전·실패 = 표시)
  let bizStart = null;  // 오늘 판매일 시작 (실시간 변경분 노출 판정)
  // found: 기존고객 조회 결과 / needAddr·needCC: 이번 주문에서 입력받을 항목
  let st = { found: null, needAddr: false, needCC: false };
  let history = [];
  const dlg = $('#dlg');

  $('#shopName').textContent = C.SHOP_NAME;
  document.title = 'Live Order';  // 12/18 페이지명 영문 (탭별 제목은 render에서)

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    (document.querySelector('dialog[open]') || document.body).appendChild(t);  // 열린 창 위에 보이도록
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
  }

  // ─── 장바구니 (목록 상품 + 요청상품) ───
  const soldOut = p => p.stock === 0;
  const maxQty = p => (p.kind === '샘플' ? 1 : Math.min(MAX_QTY, p.stock ?? MAX_QTY));  // 12/30 남은 수량까지만
  const hasSizes = p => Array.isArray(p.sizes) && p.sizes.length > 0;
  const sizePrice = (p, size) => {
    const z = hasSizes(p) && p.sizes.find(x => x.size === size);
    return z && z.price != null ? z.price : p.price;  // 사이즈 가격 비면 기본 가격
  };
  const minPrice = p => (hasSizes(p) ? Math.min(...p.sizes.map(z => sizePrice(p, z.size))) : p.price);
  // 가격 문의: 얼리버드·이벤트·전시 중 가격 0원(미입력) 상품 → 장바구니·주문 대신 카톡 문의
  const askPrice = p => p.ptype !== '라이브' && !(hasSizes(p) ? Math.max(...p.sizes.map(z => sizePrice(p, z.size))) : p.price);
  const priceLabel = p => askPrice(p) ? (S01 ? '' : '가격 문의') : won(minPrice(p)) + (hasSizes(p) && p.sizes.some(z => sizePrice(p, z.size) !== minPrice(p)) ? '~' : '');
  // 상품명 없이 올리면 DB가 '새상품 #번호' 자동 부여(주문 구분용) → 목록·상세에서는 공란 (12/30 모든 탭)
  // 12/31 shop01: 이름 없는 상품 = 상품코드(S01-0012)가 이름 → 목록은 공란, 상세에서만 작게
  const codeName = p => S01 && !!p.s01_code && p.name === p.s01_code;
  const showName = p => (/^(새상품|샘플) #\d+$/.test(p.name) || codeName(p) ? '' : p.name);
  // 12/31 shop01: 관리자가 컬러·사이즈를 적지 않은 상품 = DB 기본값(사진컬러·프리사이즈) → 구매자 화면에서는 숨기고 자동 선택, 주문 기록에는 그대로
  const noColor = p => S01 && colorsOf(p).length === 1 && p.colors[0] === '사진컬러';
  const noSize = p => S01 && hasSizes(p) && p.sizes.length === 1 && p.sizes[0].size === '프리사이즈' && !(p.sizes[0].dim || []).length;
  const colorsOf = p => (Array.isArray(p.colors) ? p.colors : []);
  const photosOf = p => [p.image_url, ...(Array.isArray(p.detail_urls) ? p.detail_urls : [])].filter(Boolean);  // 대표 + 세부
  const thumbOf = p => p.thumb_url || p.image_url;  // 목록·장바구니는 작은 사진
  // 12/30 컬러 번호: 옵션 칸 = "2" 그대로, 그 외(장바구니·주문 확인·포장카드) = "컬러 2" (색 이름이면 그대로)
  const isNum = c => /^\d+$/.test(c || '');
  const colorTxt = c => c || '';
  // 1/1 상품 링크·문의 문구 = 여기 한 곳에서만 만듦 (라이브·바로배송·공구·shop01 공통, 문의 버튼을 추가할 때도 askText 사용). /shop은 shop.html의 ask()
  const productUrl = id => location.origin + location.pathname + '?p=' + id;
  const askText = (title, items) => `[${title}]` + (items.length > 1 ? '\n' : ' ') + items.map(({ p, size, color }) => [
    S01 ? [p.s01_code || '상품번호 ' + p.id, showName(p)].filter(Boolean).join(' ') : p.name,
    size && !noSize(p) && '사이즈: ' + size,
    color && !noColor(p) && '컬러: ' + colorTxt(color),
    !S01 && '상품번호: ' + p.id,
    productUrl(p.id),
  ].filter(Boolean).join('\n')).join('\n\n');
  const colorBig = c => (isNum(c) ? '컬러 ' + c : c || '');
  const labelsOf = p => (ptypeOf(p) === '공구' && colorsOf(p).length && Array.isArray(p.label_urls) ? p.label_urls : []);  // 라벨 사진(번호 적은 사진)
  const noCombo = (p, size, color) => !!(size && color && Array.isArray(p.no_combo) && p.no_combo.includes(size + '|' + color));  // 없는 조합
  const optText = (size, color) => { const o = [size, color].filter(Boolean); return o.length ? ` (${o.join('/')})` : ''; };  // 주문 시트 제품명과 같은 형식
  const keyOf = (id, size, color) => (size || color ? `${id}|${size || ''}|${color || ''}` : String(id));
  const parseKey = k => {
    const a = k.split('|');
    if (a.length < 3) return { id: Number(a[0]), size: a[1] || '', color: '' };  // 이전 형식 "id|사이즈"
    return { id: Number(a[0]), size: a.slice(1, -1).join('|'), color: a[a.length - 1] };
  };
  const productQty = id => Object.keys(cart).reduce((s, k) => s + (parseKey(k).id === id ? cart[k] : 0), 0);
  const items = () => [
    ...Object.keys(cart).map(k => {
      const { id, size, color } = parseKey(k);
      const p = cartProduct(id);
      if (!p || askPrice(p)) return null;  // 가격 문의 상품은 주문 불가
      return {
        key: k, id, size, color, img: thumbOf(p), quick: ptypeOf(p) === '전시', gb: ptypeOf(p) === '공구', closed: !site.includes(p),  // closed = 접수 OFF인 라이브 상품
        name: p.name + optText(size, colorBig(color)),
        base: codeName(p) ? '' : p.name, hs: noSize(p), hc: noColor(p),  // base = 화면 표시용 (이름 없으면 공란), hs·hc = 숨길 옵션
        raw: p.name + optText(size, color), labels: labelsOf(p),  // raw = 서버 주문 상품명과 같은 형식 (완료 화면 대조)
        price: sizePrice(p, size),
        qty: cart[k],
        max: maxQty(p) - (productQty(id) - cart[k]),  // 새상품은 사이즈 합계 10개
      };
    }).filter(Boolean),
    ...reqs.map(r => ({ key: r.key, id: 'req' + r.key, name: r.name, base: '[요청] ' + r.name, price: r.price, qty: 1, max: 1, req: true })),
  ];
  const cartProduct = id => site.find(x => x.id === id) || liveOff.find(x => x.id === id);
  const openItems = () => items().filter(p => !p.closed);  // 지금 주문할 수 있는 상품
  // 12/29 장바구니 체크: 처음에는 전부 체크, 해제한 상품은 주문에서 빠지고 장바구니에 남음
  const off = new Set();
  const picked = () => openItems().filter(p => !off.has(String(p.key)));
  const sum = list => list.reduce((s, p) => s + p.price * p.qty, 0);
  const count = list => list.reduce((s, p) => s + p.qty, 0);
  const saveCart = () => { store.set(CART_KEY, cart); if (TABBED) store.set('reqs', reqs); };

  // ─── 상품 목록 ───
  async function refresh() {
    let st;
    try {
      st = await api.liveState(S01);
    } catch (e) {
      toast('상품을 불러오지 못했습니다');
      return;
    }
    if (S01) store.set('s01_state', { t: Date.now(), show_tabs: st.show_tabs, products: st.products });
    accepting = st.accepting;
    showTabs = st.show_tabs || null;
    bizStart = st.biz_start;
    if (st.now) skew = new Date(st.now).getTime() - Date.now();  // 12/19 서버 시각 기준 (휴대폰 시계 오차 무시)
    scheduleDayChange();
    if (st.hint != null) $('#hintTxt').textContent = st.hint;
    if (st.closed_text != null) $('#closedTxt').textContent = st.closed_text;
    if (st.notice_ver !== notice.ver) {
      notice = { text: st.notice || '', ver: st.notice_ver };
      renderNotice();
      $('#fTerms').checked = false;  // 안내가 바뀌면 다시 동의
      sendReady();
    }
    allProducts = st.products;
    liveOff = TABBED && !accepting && Array.isArray(st.live_off) ? st.live_off : [];
    split();
    promo = Array.isArray(st.promo) ? st.promo : [];
    checkShop(true);  // 새로 추가된 사이트만 바로 확인
    prune();
    render();
    refreshDetail();
    // 12/19 공유 링크 (/groupbuy?p=상품번호): 처음 1번만 상세 열기, 없으면 마감 안내
    const pid = deepPid;
    deepPid = null;
    if (pid) {
      const p = site.find(x => String(x.id) === pid);
      if (p && !inTab(p)) setTab(ptypeOf(p), location.search);  // 12/30 링크 상품이 있는 탭으로
      if (p) openDetail(p); else toast(S01 || (TABBED && !GB_PAGE) ? '판매 종료된 상품입니다' : '마감된 공구입니다');
    }
  }
  // 12/29 shop01 재방문: 저장된 목록 먼저 표시 → 최신 정보로 바로 교체 (24시간 지난 목록은 사용 안 함, 주문 때 서버가 다시 확인)
  function showCached() {
    const c = store.get('s01_state', null);
    if (!c || !Array.isArray(c.products) || !c.products.length || Date.now() - c.t > 864e5) return;
    showTabs = c.show_tabs || null;
    allProducts = c.products;
    split();
    render();
  }
  let deepPid = new URLSearchParams(location.search).get('p');

  // 판매 종료·품절·옵션 바뀐 상품은 장바구니에서 제외
  function prune() {
    let before = Object.keys(cart).length;
    const next = {};
    const used = {};
    Object.keys(cart).forEach(k => {
      let { id, size, color } = parseKey(k);
      const p = cartProduct(id);
      if (S01 && p) {  // 12/31 기본 옵션이 생기기 전에 담은 상품 = 기본 옵션으로 이어서 보관
        if (!size && hasSizes(p) && p.sizes.length === 1 && p.sizes[0].size === '프리사이즈') size = '프리사이즈';
        if (!color && colorsOf(p).length === 1 && colorsOf(p)[0] === '사진컬러') color = '사진컬러';
      }
      if (!p && allProducts.some(x => x.id === id)) { before--; return; }  // 12/19 다른 페이지(라이브·다른 공구) 상품 = 안내 없이 제외
      if (!p || soldOut(p) || (hasSizes(p) ? !p.sizes.some(z => z.size === size) : size)) return;
      if (colorsOf(p).length ? !colorsOf(p).includes(color) : color) return;
      if (noCombo(p, size, color)) return;  // 12/27 없는 조합
      const q = Math.min(cart[k], maxQty(p) - (used[id] || 0));
      if (q < 1) return;
      next[keyOf(id, size, color)] = q;
      used[id] = (used[id] || 0) + q;
    });
    cart = next;
    if (Object.keys(cart).length < before) toast('품절·판매 종료된 상품이 장바구니에서 빠졌습니다');
    saveCart();
  }

  // 실시간: 바뀐 상품 1개만 반영 (전체 다시 받지 않음). 접수 ON/OFF·문구 변경은 전체 새로고침
  // 노출 규칙 = 서버 product_on: 종료일 있으면 종료일까지 / 없으면 오늘 판매일, 얼리버드 소진 시 숨김, 접수 OFF면 라이브만 제외
  const visibleNow = r => r && r.active && !r.hidden && bizStart &&
    (!r.start_at || new Date(r.start_at).getTime() <= nowMs()) &&
    (r.end_at ? new Date(r.end_at).getTime() > nowMs() : r.ptype === '공구' || r.ptype === '전시' || new Date(r.shown_at) >= new Date(bizStart)) &&
    !(r.ptype === '얼리버드' && (r.stock ?? 1) <= 0) && (accepting || ptypeOf(r) !== '라이브');
  const pick = r => ({
    id: r.id, name: r.name, price: r.price, image_url: r.image_url, kind: r.kind, stock: r.stock, sizes: r.sizes,
    colors: r.colors, thumb_url: r.thumb_url, detail_urls: r.detail_urls, shown_at: r.shown_at,
    ptype: r.ptype, end_at: r.end_at, list_price: r.list_price, start_at: r.start_at, gb_no: r.gb_no,
    label_urls: r.label_urls, no_combo: r.no_combo, s01_tab: r.s01_tab, s01_code: r.s01_code, s01_memo: r.s01_memo, s01_ord: r.s01_ord,
  });
  // 1/1 shop01 = 관리자가 정한 순서(s01_ord), 없으면 공개한 시각
  const s01Key = p => (S01 && p.s01_ord != null ? p.s01_ord : Date.parse(p.shown_at) / 1000);
  function onLive(pl) {
    if (!pl || pl.table !== 'products' || !bizStart) return refresh();
    const row = pl.new && pl.new.id != null ? pl.new : null;
    const id = row ? row.id : pl.old && pl.old.id;
    if (id == null) return refresh();
    const had = allProducts.some(x => x.id === id);
    if (!had && !visibleNow(row)) return;  // 구매자 화면과 무관한 변경 (지난·숨김 상품)
    allProducts = allProducts.filter(x => x.id !== id);
    if (visibleNow(row)) {
      allProducts.push(pick(row));
      allProducts.sort((a, b) => s01Key(b) - s01Key(a) || b.id - a.id);
    }
    split();
    prune();
    render();
    refreshDetail();
  }

  // 06:00 판매일 바뀌는 시각에 1회 새로고침 (전날 상품 숨김)
  let dayTimer;
  function scheduleDayChange() {
    clearTimeout(dayTimer);
    if (!bizStart) return;
    const ms = new Date(bizStart).getTime() + 24 * 60 * 60 * 1000 - Date.now() + 5000;
    if (ms > 0 && ms < 2 ** 31 - 1) dayTimer = setTimeout(refresh, ms);
  }

  const ptypeOf = p => p.ptype || '라이브';
  // ─── 12/19 공구1·2·3 묶음 ───
  const gbOf = p => Number(p.gb_no) || 1;
  const gbKey = n => (n === 1 ? '공구' : '공구' + n);  // 노출 스위치 이름 (공구1 = 기존 '공구')
  const gbShown = n => !showTabs || showTabs[gbKey(n)] !== false;
  // 이 주소에서 주문할 수 있는 상품. 바로배송은 노출 OFF여도 링크 상세·주문 가능(목록·탭에서만 숨김, 기존 규칙)
  const inSite = p => (S01 ? ptypeOf(p) === '공구' && gbOf(p) === 4
    : ptypeOf(p) === '공구' ? gbOf(p) !== 4 && gbShown(gbOf(p)) : TABBED && TABS.includes(ptypeOf(p)));
  const listed = p => ptypeOf(p) !== '전시' || !showTabs || showTabs.전시 !== false;
  const inTab = p => ptypeOf(p) === tab && listed(p);
  const tabOpen = t => t === '라이브' || site.some(p => ptypeOf(p) === t && listed(p));  // 상품 없는 탭 숨김. 라이브 = 직접 요청하기·접수 안내가 있어 항상 표시
  function split() {
    site = allProducts.filter(inSite);
    if (TABBED && !tabOpen(tab)) tab = '라이브';
    products = site.filter(inTab);
  }
  function setTab(t, search = '') {
    if (!TABBED || !tabOpen(t)) return;
    tab = t;
    window.history.replaceState(window.history.state, '', TAB_PATH[t] + search);
    split();
    render();
    scrollTo({ top: 0 });
  }
  // ─── 12/19 공구: 마감 칩·남은 시간·기존가 (서버 시각 기준) ───
  const nowMs = () => Date.now() + skew;
  const kstDayNo = ms => Math.floor((ms + 9 * 36e5) / 864e5);
  const kd = ms => new Date(ms + 9 * 36e5);
  const WK = '일월화수목금토';
  const SOLD = '<span class="soldout">품절</span>';
  const TITLE = { 라이브: 'Live Order', 전시: '2days', 공구: 'Group Buy' };
  // 12/30 화면 디자인 = 모든 주소가 body.lp (index.html·shop01.html에 고정)
  document.body.classList.toggle('s01', S01);
  $('#shopName').textContent = S01 ? 'SHOP' : GB_SITE ? '공구' : C.SHOP_NAME;
  $('#orderBtn').textContent = '담은 상품 주문';
  // 12/29 목록 버튼 = 큰 화살표, 담기 = 작은 장바구니 아이콘
  $('#detail .dt-top [data-close]').innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>목록';
  $('#dtAdd').innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2.2l2.3 11h10.2l2-7.5H6.2"/><circle cx="9" cy="19" r="1.3"/><circle cx="16.5" cy="19" r="1.3"/></svg>'; $('#dtAdd').setAttribute('aria-label', '장바구니 담기');
  if (S01) document.querySelectorAll('a[href="/order"]').forEach(a => { a.href = '/order?s=shop01'; });  // 주문조회 뒤로가기 = shop01
  if (/[?&]t=/.test(location.search)) window.history.replaceState(null, '', (TABBED ? TAB_PATH[tab] : '/groupbuy') + location.search.replace(/([?&])t=[^&]*&?/, '$1').replace(/[?&]$/, ''));  // 예전 ?t= 주소
  $('#ptabs').addEventListener('click', e => {
    const b = e.target.closest('[data-ptab]');
    if (b && b.dataset.ptab !== tab) setTab(b.dataset.ptab);
  });

  // 12/28 헤더 아이콘(고양이·가랜드·풍선): 접속할 때마다 무작위, 같은 그림은 연속 X, 화면 폭에 맞춰 개수 자동
  // 첫 접속 때만 움직임(아이콘마다 속도 다름) → 정지. 스크롤 중에는 잠시 멈춤
  const HD_PLAY = 7;  // 움직이는 시간(초)
  const HD_KIND = [['cat', 1.7], ['flag', 1.5], ['heart', 2.4]];  // [badges/hd-○○.webp, 기본 1회 시간(초)]
  const HD_W = 36, HD_GAP = 6;
  let hdDone = false, hdFit = null;
  // 12/31 shop01: SHOP 옆 GIF 1개. gif/1.gif, 2.gif … 번호 순서로 있는 만큼 찾아 접속할 때마다 무작위 (직전 그림 제외). 없으면 글자만
  async function hdGif() {
    let n = 0;
    try {
      while (n < 30) {
        const res = await fetch(`gif/${n + 1}.gif`, { method: 'HEAD' });
        if (!res.ok || !/^image\//.test(res.headers.get('content-type') || '')) break;
        n++;
      }
    } catch (e) { /* 연결 실패 = 찾은 만큼만 */ }
    if (!n) return;
    const last = store.get('s01_gif', 0), can = Array.from({ length: n }, (_, i) => i + 1).filter(i => n === 1 || i !== last);
    const pickNo = can[Math.floor(Math.random() * can.length)];
    store.set('s01_gif', pickNo);
    const im = new Image();
    im.alt = '';
    im.className = 'hd-gif';
    im.src = `gif/${pickNo}.gif`;
    $('#hdIcons').append(im);
    $('#hdIcons').hidden = false;
  }
  function hdIntro() {
    if (hdDone) return;
    hdDone = true;
    if (S01) return hdGif();
    const box = $('#hdIcons'), order = [];
    box.hidden = false;
    const add = move => {
      const i = order.length, seen = order.slice(0, i);
      const can = HD_KIND.map((_, k) => k).filter(k => k !== order[i - 1] && (i > 2 || !seen.includes(k)));  // 처음 3개 = 3종류 모두
      order.push(can[Math.floor(Math.random() * can.length)]);
      const [name, base] = HD_KIND[order[i]];
      const el = document.createElement('i');
      el.className = 'hd-' + name;
      if (move) {
        const sec = base * (0.6 + Math.random() * 1.2);  // 속도: 기본의 0.6~1.8배 시간
        el.style.animation = `hdplay ${sec.toFixed(2)}s steps(30) ${(-Math.random() * sec).toFixed(2)}s ${Math.max(2, Math.round(HD_PLAY / sec) + 1)}`;
      }
      box.appendChild(el);
    };
    const fit = move => {
      const n = Math.max(0, Math.floor((box.clientWidth + HD_GAP) / (HD_W + HD_GAP)));
      while (order.length > n) { order.pop(); box.lastChild.remove(); }
      while (order.length < n) add(move);
    };
    fit(!matchMedia('(prefers-reduced-motion: reduce)').matches);
    hdFit = () => fit(false);  // 주문조회 글자가 새로 보이면 개수 다시 맞춤
    addEventListener('resize', hdFit);
    let t;
    addEventListener('scroll', () => {
      box.classList.add('pause');
      clearTimeout(t);
      t = setTimeout(() => box.classList.remove('pause'), 250);
    }, { passive: true });
  }
  function render() {
    const tabs = TABBED ? TABS.filter(tabOpen) : [];
    $('#ptabs').hidden = tabs.length < 2;
    $('#ptabs').innerHTML = tabs.map(t => `<button type="button" data-ptab="${t}"${t === tab ? ' class="on" aria-current="page"' : ''}>${TAB_NAME[t]}</button>`).join('');
    document.title = S01 ? 'shop01' : GB_SITE ? C.GB_NAME || TITLE.공구 : TITLE[tab];
    const onLiveTab = tab === '라이브', gbTab = tab === '공구';
    const shown = products;
    $('#empty').textContent = S01 ? '등록된 상품이 없습니다.' : gbTab ? '진행 중인 공구가 없습니다.' : '현재 판매 중인 상품이 없습니다.';
    $('#closed').hidden = accepting || !onLiveTab;
    $('#hint').hidden = !accepting || !onLiveTab;
    // 헤더 오른쪽: 공구 = 주문조회, 라이브 = live 배지(접수 중)
    $('#liveImg').hidden = !onLiveTab || !accepting;
    if (!$('#liveImg').hidden && !$('#liveImg').src) $('#liveImg').src = $('#liveImg').dataset.src;
    $('#reqOpen').hidden = !onLiveTab;  // 12/19 직접 요청하기 = 라이브 탭만
    // 12/29 주문조회: 목록 맨 아래 작은 글자, 주문한 적 있는 휴대폰만 오른쪽 위에도 표시
    $('#trackLink').hidden = !S01 && (!gbTab || !store.get('track', null));
    if (hdFit) hdFit();
    $('#lpFoot').hidden = !gbTab;
    $('#sortBar').hidden = true;  // 12/31 shop01 정렬 = 탭 줄 오른쪽 드롭다운
    if (S01) $('#s01Sort').hidden = shown.length < 2;
    renderGbCards(shown);
    hdAfterPhotos();
    $('#empty').hidden = (!accepting && onLiveTab) || shown.length > 0;
    const list = items();
    $('#cartBar').hidden = list.length === 0;
    renderPromo(list.length === 0);
    renderDue();
    $('#cartCount').textContent = count(list);
    const open = openItems();
    $('#cartTotal').textContent = open.length ? won(sum(open)) : '접수 시간 아님';
    if (dlg.open && !$('#s-cart').hidden) renderCart();
  }


  // ─── 12/28 공구 카드: 사진·상품명(왼쪽)·가격(오른쪽)만. 누르면 상세에서 옵션 선택·주문 ───
  // ─── 12/28 카테고리: 관리자가 공구1·2·3에 적은 이름(show_tabs.gb_names). 이름 없는 공구 = 제목 없이 맨 앞, 같은 이름 = 합침 ───
  // 표시 순서: 관리자 ▲▼ (show_tabs.gb_order, 없으면 1·2·3)
  const gbOrder = () => { const o = (showTabs || {}).gb_order; return [...new Set([...(Array.isArray(o) ? o.map(Number) : []), 1, 2, 3])].filter(n => n >= 1 && n <= 3); };
  // 12/29 shop01 정렬: 최신순(기본)·최저가순·최고가순. 가격 없는 상품은 뒤, 품절은 맨 뒤
  let sortBy = 'rec';  // 1/1 추천순 = 관리자가 정한 순서
  const sortCmp = (a, b) => {
    if (!S01 || sortBy === 'rec') return 0;  // 서버 순서
    if (sortBy === 'new') return new Date(b.shown_at) - new Date(a.shown_at) || b.id - a.id;
    if (sortBy === 'due') return (s01End(a) || 9e15) - (s01End(b) || 9e15);  // 12/31 마감임박순, 상시 판매는 뒤
    return askPrice(a) - askPrice(b) || (sortBy === 'low' ? minPrice(a) - minPrice(b) : minPrice(b) - minPrice(a));
  };
  if (S01) {  // 12/31 [탭 …… 최신순 ▾] 한 줄, 스크롤해도 고정
    const row = document.createElement('div');
    row.className = 's01row';
    $('#gbCats').before(row);
    row.append($('#gbCats'));
    row.insertAdjacentHTML('beforeend', `<label id="s01Sort" class="s01sort" hidden><span>추천순</span><select aria-label="정렬"><option value="rec">추천순</option>${[...$('#sortBar').children].map(b => `<option value="${b.dataset.sort}">${b.textContent}</option>`).join('')}</select></label>`);
    $('#s01Sort select').onchange = e => {
      sortBy = e.target.value;
      $('#s01Sort span').textContent = e.target.selectedOptions[0].textContent;
      render();
      scrollTo({ top: Math.min(scrollY, $('.top').offsetHeight) });
    };
  }
  // 12/29 사진 로딩: 처음 받는 사진만 연회색 칸 → 부드럽게 표시
  const seenImg = new Set();
  function fadeImgs(box) {
    box.querySelectorAll('img').forEach(im => {
      if (im.complete && im.naturalWidth) seenImg.add(im.src);
      if (seenImg.has(im.src)) return;
      im.classList.add('ld');
      const done = () => { seenImg.add(im.src); im.classList.remove('ld'); };
      im.addEventListener('load', done, { once: true });
      im.addEventListener('error', done, { once: true });
    });
  }
  // 헤더 그림은 첫 화면 상품 사진 다음에 받음 (최대 2.5초 대기)
  let hdWait = false;
  function hdAfterPhotos() {
    if (hdWait) return;
    hdWait = true;
    const ims = [...document.querySelectorAll('#products img')].slice(0, 4).filter(im => !im.complete);
    Promise.race([
      Promise.all(ims.map(im => new Promise(r => { im.addEventListener('load', r); im.addEventListener('error', r); }))),
      new Promise(r => setTimeout(r, 2500)),
    ]).then(hdIntro);
  }
  // ─── 12/29 공구 마감 안내 (럭키픽만): 상세 = D-2부터, 목록 = 마감 당일만. 서버 시각·실제 종료일 기준 ───
  function dueOf(p) {
    if (S01 || ptypeOf(p) !== '공구' || !p.end_at || soldOut(p)) return null;
    const end = new Date(p.end_at).getTime(), left = end - nowMs();
    if (left <= 0) return null;
    const n = kstDayNo(end - 1) - kstDayNo(nowMs());  // 0시 정각 마감 = 전날 자정
    const d = kd(end - 1), hm = kd(end).toISOString().slice(11, 16);
    if (n > 2) return null;
    if (n > 0) return { today: false, end, txt: `공구 마감 D-${n}일 · ${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WK[d.getUTCDay()]})까지` };
    const m = Math.max(1, Math.floor(left / 6e4)), h = Math.floor(m / 60);
    return { today: true, end, when: `오늘 ${hm === '23:59' || hm === '00:00' ? '자정' : hm} 마감`, left: (h ? h + '시간 ' : '') + (m % 60 ? m % 60 + '분 ' : '') + '남음' };
  }
  // 12/31 shop01 마감 표시: 목록 = 전날·당일만, 상세 = 날짜와 남은 시간(당일은 초 단위). 상시 판매(2099년)는 표시 없음
  const s01End = p => { const t = S01 && p.end_at ? new Date(p.end_at).getTime() : 0; return t && kd(t).getUTCFullYear() < 2090 ? t : 0; };
  function s01Due(p) {
    const end = s01End(p), left = end - nowMs();
    if (!end || left <= 0 || soldOut(p)) return null;
    const n = kstDayNo(end - 1) - kstDayNo(nowMs()), d = kd(end - 1);
    if (n > 1) return { txt: `${d.getUTCMonth() + 1}/${d.getUTCDate()}(${WK[d.getUTCDay()]}) 마감 · ${n}일 남음` };
    if (n === 1) return { badge: '내일 마감', txt: '내일 마감 · 1일 남음' };
    const t = Math.floor(left / 1000), z = v => String(v).padStart(2, '0');
    return { today: true, badge: '오늘 마감', txt: `오늘 마감 · ${z(Math.floor(t / 3600))}:${z(Math.floor(t / 60) % 60)}:${z(t % 60)} 남음` };
  }
  function renderDue() {
    const list = products.map(p => ({ p, d: dueOf(p) })).filter(x => x.d && x.d.today).sort((a, b) => a.d.end - b.d.end);
    const bar = $('#dueBar'), x = list[0];
    bar.hidden = !x;
    if (!x) return;
    const name = String(((showTabs || {}).gb_names || {})[gbOf(x.p)] || '').trim();
    bar.dataset.id = x.p.id;
    bar.textContent = `${name ? name + ' ' : ''}공구 ${x.d.when} · ${x.d.left} ›`;
  }
  $('#dueBar').onclick = () => {  // 그 공구 위치로 이동
    const card = document.querySelector(`#products [data-id="${$('#dueBar').dataset.id}"]`);
    if (!card) return;
    let h = card;
    while (h && !h.classList.contains('gcat')) h = h.previousElementSibling;
    scrollTo({ top: (h || card).getBoundingClientRect().top + scrollY - catTop() - 12, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  // 12/29 shop01 탭: 관리자가 만든 탭(show_tabs.s01_tabs = [{id, name}]) + 맨 앞 [전체]. 누르면 그 탭 상품만, 상품 없는 탭은 숨김
  let s01Tab = 0;
  const s01Tabs = () => { const t = (showTabs || {}).s01_tabs; return (Array.isArray(t) ? t : []).filter(t => products.some(p => p.s01_tab === t.id)); };
  function gbCats(shown) {
    if (S01) {
      if (!s01Tabs().some(t => t.id === s01Tab)) s01Tab = 0;
      const list = shown.filter(p => !s01Tab || p.s01_tab === s01Tab);
      return list.length ? [{ name: '', list: list.sort((a, b) => soldOut(a) - soldOut(b) || sortCmp(a, b)) }] : [];
    }
    if (tab !== '공구') return shown.length ? [{ name: '', list: [...shown].sort((a, b) => soldOut(a) - soldOut(b)) }] : [];  // 라이브·바로배송 = 최신순, 품절 맨 뒤
    const names = (showTabs || {}).gb_names || {};
    const map = new Map([['', []]]);
    gbOrder().forEach(n => {
      const list = shown.filter(p => gbOf(p) === n);
      if (!list.length) return;
      const name = String(names[n] || '').trim();
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(...list);
    });
    return [...map].map(([name, list]) => ({ name, list: list.sort((a, b) => soldOut(a) - soldOut(b) || sortCmp(a, b)) })).filter(c => c.list.length);  // 품절 = 카테고리 안 맨 뒤
  }
  const catBar = $('#gbCats');
  const barTop = () => S01 ? 0 : $('.top').offsetHeight + $('#ptabs').offsetHeight;
  const catTop = () => barTop() + catBar.offsetHeight;
  let catHold = 0;   // 카테고리를 누른 뒤 이동하는 동안은 선택 표시 고정
  let catJump = GB_PAGE > 1;  // /groupbuy2·3 링크 = 처음 1번 그 카테고리로 이동
  function catOn(i) {
    catBar.querySelectorAll('button').forEach((b, n) => {
      const on = n === i;
      if (on && !b.classList.contains('on')) catBar.scrollTo({ left: b.offsetLeft - 40 });
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
  }
  function catSpy() {
    if (S01 || catBar.hidden || Date.now() < catHold) return;
    const hs = [...document.querySelectorAll('.gcat')];
    const end = innerHeight + scrollY >= document.documentElement.scrollHeight - 2 && scrollY > 0;
    let i = 0;
    hs.forEach((h, n) => { if (end || h.getBoundingClientRect().top <= catTop() + 24) i = n; });
    catOn(i);
  }
  function catGo(i, smooth) {
    const h = document.querySelectorAll('.gcat')[i];
    if (!h) return;
    catHold = Date.now() + (smooth ? 900 : 200);
    catOn(i);
    scrollTo({ top: h.getBoundingClientRect().top + scrollY - catTop() - 12, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  }
  catBar.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (b && S01) { s01Tab = Number(b.dataset.tab); render(); scrollTo({ top: Math.min(scrollY, $('.top').offsetHeight) }); return; }
    if (b) catGo([...catBar.children].indexOf(b), true);
  });
  addEventListener('scroll', catSpy, { passive: true });
  // 맨 위로 버튼: 메인 = 화면 1개 이상, 상세 = 사진 영역 1개 이상 내려가면 표시
  const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
  const sc = $('#dtScroll');
  addEventListener('scroll', () => $('#toTop').classList.toggle('on', scrollY > innerHeight), { passive: true });
  sc.addEventListener('scroll', () => $('#dtTop').classList.toggle('on', sc.scrollTop > sc.clientHeight), { passive: true });
  $('#toTop').onclick = () => scrollTo({ top: 0, behavior: smooth() });
  $('#dtTop').onclick = () => sc.scrollTo({ top: 0, behavior: smooth() });
  function renderGbCards(shown) {
    const cats = gbCats(shown);
    const named = cats.filter(c => c.name);
    const title = cats.length > 1;  // 1개뿐이면 카테고리 줄·제목 숨김
    shown = cats.flatMap(c => c.list);
    const first = new Map(title ? named.map(c => [c.list[0].id, c.name]) : []);  // 제목을 붙일 첫 상품
    catBar.hidden = named.length < 2;
    const key = named.map(c => c.name).join('|');
    if (catBar.dataset.key !== key) {
      catBar.dataset.key = key;
      catBar.innerHTML = named.map(c => `<button type="button">${esc(c.name)}</button>`).join('');
    }
    if (S01) {
      const tabs = s01Tabs(), k = JSON.stringify(tabs);
      catBar.hidden = !tabs.length;
      if (catBar.dataset.key !== k) {
        catBar.dataset.key = k;
        catBar.innerHTML = [{ id: 0, name: '전체' }, ...tabs].map(t => `<button type="button" data-tab="${t.id}">${esc(t.name)}</button>`).join('');
      }
      catOn([...catBar.children].findIndex(b => Number(b.dataset.tab) === s01Tab));
    }
    $('.top').classList.toggle('catted', !catBar.hidden || !$('#ptabs').hidden);
    $('#ptabs').style.top = $('.top').offsetHeight + 'px';
    catBar.style.top = barTop() + 'px';
    const box = $('#products');
    box.classList.add('gbl');
    box.classList.toggle('one', shown.length === 1);  // 휴대폰에서 1개뿐이면 크게, 2개부터 2열
    box.innerHTML = shown.map((p, i) => {
      const due = s01Due(p);
      const out = soldOut(p), src = shown.length === 1 ? p.image_url || thumbOf(p) : thumbOf(p);  // 1줄 1개 = 큰 사진
      return `${first.has(p.id) ? `<h2 class="gcat">${esc(first.get(p.id))}</h2>` : ''}<article class="card${out ? ' out' : ''}" data-id="${p.id}">
        <button class="media" type="button" data-detail="${p.id}" aria-label="${esc(showName(p) || '상품')} 상세 보기">
          ${src ? `<img src="${esc(src)}" alt="${esc(showName(p))}"${i > 1 ? ' loading="lazy"' : ''}>` : `<span class="noimg">${esc(showName(p))}</span>`}
          ${out ? SOLD : due && due.badge ? `<span class="s01b${due.today ? ' today' : ''}">${due.badge}</span>` : ''}
        </button>
        <div class="gbody" data-detail="${p.id}"><h2>${esc(showName(p))}</h2><div class="price">${priceLabel(p)}</div></div>
      </article>`;
    }).join('');
    fadeImgs(box);
    if (catJump && !deepPid && tab === '공구') {
      catJump = false;
      const i = named.findIndex(c => c.list.some(p => gbOf(p) === GB_PAGE));
      if (!catBar.hidden && i > 0) return catGo(i, false);
    }
    catSpy();
  }
  // 바로 주문: 담고 주문서 열기. 이미 담긴 옵션은 수량 그대로
  function orderNow(p, size, color) {
    const k = keyOf(p.id, size, color);
    off.delete(k);
    if (!cart[k]) {
      if (productQty(p.id) >= maxQty(p)) return toast(qtyFullMsg(p));
      cart[k] = 1;
      saveCart();
      render();
    }
    if (detail.open) detail.close();
    openOrder();
  }

  // ─── 쇼핑몰 홍보: 타이틀 사진만. 누르면 쇼핑몰 상품 새 창 ───
  // 하단 막대: 3.5장 보임, 4장 이상이면 3초마다 1장씩 이동(끝 → 1번 무한 반복), 손가락 닿으면 멈춤
  const badImg = new Set();  // 사진이 지워진 상품은 숨김
  // 그 사이트 쇼핑몰 OFF·목록에서 삭제된 상품은 숨김, 대표 사진 교체(버전)는 새 사진으로
  function promoView(x) {
    if (!x || !x.img || !x.url || badImg.has(x.pid)) return null;
    const s = siteState[api.promoSrc(x)];
    if (s === false) return null;
    if (s instanceof Map) {
      const id = String(api.promoId(x));
      if (!s.has(id)) return null;
      if (s.get(id)) return { ...x, img: x.img.split('?')[0] + '?v=' + s.get(id) };
    }
    return x;
  }
  // 순서: 구매자가 페이지에 들어올 때마다 무작위 (머무는 동안은 고정, 새로 추가된 상품도 무작위 자리)
  const promoRank = new Map();
  const rankOf = pid => { if (!promoRank.has(pid)) promoRank.set(pid, Math.random()); return promoRank.get(pid); };
  const promoList = () => promo.map(promoView).filter(Boolean).sort((a, b) => rankOf(a.pid) - rankOf(b.pid));
  const promoCard = (x, cls) => `<a class="${cls}" href="${esc(x.url)}" target="_blank" rel="noopener" data-pid="${esc(x.pid)}"><img src="${esc(x.img)}" alt="쇼핑몰 신상품" loading="lazy" data-pid="${esc(x.pid)}"></a>`;
  let promoKey = '';
  // 하단 막대: 손가락 좌우 스크롤(카드 단위로 멈춤) + ‹ › 버튼 + 3초 자동 이동(끝 → 처음으로 되감기)
  // 손가락·마우스가 닿아 있으면 멈춤, 뗀 뒤 5초 후 다시 이동
  const vp = $('#pbVp');
  let pbTimer = null;
  let pbTouch = false;
  let pbHoldUntil = 0;
  const pbHold = () => { pbHoldUntil = Date.now() + 5000; };
  const pbStepW = () => { const c = $('#promoTrack').firstElementChild; return c ? c.getBoundingClientRect().width + 8 : 0; };
  const pbAtEnd = () => vp.scrollLeft + vp.clientWidth >= vp.scrollWidth - 4;
  function pbGo(dir) {
    const w = pbStepW();
    if (!w) return;
    if (dir > 0 && pbAtEnd()) vp.scrollTo({ left: 0, behavior: 'smooth' });
    else if (dir < 0 && vp.scrollLeft <= 4) vp.scrollTo({ left: vp.scrollWidth, behavior: 'smooth' });
    else vp.scrollBy({ left: dir * w, behavior: 'smooth' });
  }
  function renderPromo(cartEmpty) {
    const list = promoList();
    const bar = $('#promoBar');
    const liveTab = tab === '라이브';  // 12/19 쇼핑몰 신상품 = 라이브 탭만 (하단 막대·완료 화면)
    const show = cartEmpty && liveTab && list.length > 0;
    bar.hidden = !show;
    document.body.classList.toggle('has-promo', show);
    // 주문 완료 카드: 앞 2장
    $('#promoDoneG').innerHTML = list.slice(0, 2).map(x => promoCard(x, 'pd-i')).join('');
    $('#promoDone').hidden = !liveTab || list.length === 0;
    const key = list.map(x => x.pid + x.img).join('|');
    if (key === promoKey) return;  // 같은 목록이면 위치·움직임 유지
    promoKey = key;
    $('#promoTrack').innerHTML = list.map(x => promoCard(x, 'pb-i')).join('');
    vp.scrollLeft = 0;
    const many = list.length >= 5;  // 4.5장 보이므로 5장부터 넘길 거리가 생김
    $('#pbNav').hidden = !many;
    clearInterval(pbTimer);
    if (many) pbTimer = setInterval(() => {
      if (!pbTouch && Date.now() > pbHoldUntil && !bar.hidden && document.visibilityState === 'visible') pbGo(1);
    }, 3000);
  }
  $('#pbPrev').onclick = () => { pbHold(); pbGo(-1); };
  $('#pbNext').onclick = () => { pbHold(); pbGo(1); };
  vp.addEventListener('touchstart', () => { pbTouch = true; }, { passive: true });
  vp.addEventListener('touchend', () => { pbTouch = false; pbHold(); });
  vp.addEventListener('touchcancel', () => { pbTouch = false; pbHold(); });
  vp.addEventListener('mouseenter', () => { pbTouch = true; });
  vp.addEventListener('mouseleave', () => { pbTouch = false; pbHold(); });
  vp.addEventListener('wheel', pbHold, { passive: true });
  // 클릭 수 기록 (이동은 링크가 새 창으로 처리)
  document.addEventListener('click', e => {
    const a = e.target.closest('a[data-pid]');
    if (a) api.promoClick(a.dataset.pid);
  });
  // 사진이 지워졌으면 그 상품만 숨김
  document.addEventListener('error', e => {
    const im = e.target;
    if (im.tagName !== 'IMG' || !im.dataset.pid || badImg.has(im.dataset.pid)) return;
    badImg.add(im.dataset.pid);
    renderPromo(items().length === 0);
  }, true);
  // 사이트별 확인 (1분 간격, 읽기 실패 = 표시). onlyNew = 아직 확인 안 한 사이트만
  let shopChecked = 0;
  async function checkShop(onlyNew) {
    if (!onlyNew) {
      if (Date.now() - shopChecked < 60000) return;
      shopChecked = Date.now();
    }
    const srcs = [...new Set(promo.map(x => api.promoSrc(x)))].filter(s => !onlyNew || !(s in siteState));
    if (!srcs.length) return;
    await Promise.all(srcs.map(async s => {
      try { siteState[s] = await api.siteCheck(s); } catch (e) { /* 확인 실패는 무시 */ }
    }));
    renderPromo(items().length === 0);  // 목록이 그대로면 움직임 유지
  }

  $('#products').addEventListener('click', e => {
    const b = e.target.closest('[data-detail]');
    if (!b) return;
    const p = products.find(x => x.id === Number(b.dataset.detail));
    if (p) openDetail(p);
  });

  // ─── 상품 상세: 사진 + 사이즈·컬러 택1 (옵션 있으면 필수) ───
  const detail = $('#detail');
  let dt = null;  // 보고 있는 상품
  let dtSize = '';
  let dtColor = '';
  let dtEnd = false;  // 12/31-5 shop01: 보고 있는 동안 판매 종료 → 화면 유지, 버튼만 '판매 종료'
  function openDetail(p) {
    dt = p;
    dtSize = '';  // 옵션은 항상 구매자가 직접 선택
    dtColor = '';
    dtEnd = false;
    if (S01) s01Sheet(false);
    s01One();
    // 대표 사진 아래 세부 사진 세로로 (상세를 열 때만 불러옴)
    const ph = photosOf(p);
    $('#dtMedia').innerHTML = (ph.length > 1 && !S01  // 12/31-5 shop01: 위 = 대표 1장, 나머지는 아래로만
      ? `<div class="gwrap"><div class="gslide">${ph.map((u, i) => `<img src="${esc(u)}" alt="${esc(showName(p))} ${i + 1}"${i ? ' loading="lazy"' : ''}>`).join('')}</div>`
        + `<span class="gdots" id="gCnt" aria-hidden="true">${ph.map((u, i) => `<i${i ? '' : ' class="on"'}></i>`).join('')}</span></div>`
      : ph.length ? `<img src="${esc(ph[0])}" alt="${esc(showName(p))}">` : `<div class="noimg">${esc(showName(p))}</div>`)
      + (ph.length ? ZBTN : '') + SOLD.replace('<span', '<span id="dtSold" hidden');
    detail.classList.add('gb');  // 위 = 사진 넘기기, 아래 = 옵션 고정 + 세부 사진 세로 나열 (12/30 모든 상품)
    const sl = $('#dtMedia .gslide');
    if (sl) sl.addEventListener('scroll', () => { const n = Math.round(sl.scrollLeft / sl.clientWidth); [...$('#gCnt').children].forEach((d, i) => d.classList.toggle('on', i === n)); }, { passive: true });
    const det = ph.slice(1);
    const GB_MAX = 20;
    const imgs = list => list.map((u, i) => `<img src="${esc(u)}" alt="${esc(showName(p))} 세부 ${i + 1}" loading="lazy">`).join('');
    $('#dtDetails').innerHTML = imgs(det.slice(0, GB_MAX))
      + (det.length > GB_MAX ? `<button type="button" class="btn gmore" id="gMore">사진 더 보기 (${det.length - GB_MAX}장)</button>` : '');
    if (det.length > GB_MAX) $('#gMore').onclick = e => { e.currentTarget.outerHTML = imgs(det.slice(GB_MAX)); };
    $('#dtDetails').hidden = ph.length < 2;
    fadeImgs($('#dtMedia'));
    fadeImgs($('#dtDetails'));
    $('#dtName').textContent = showName(p);
    ['#dtSizeSec', '#dtColorSec'].forEach(s => $(s).classList.remove('need'));
    renderDetail();
    window.history.pushState({ detail: true }, '');  // 휴대폰 뒤로가기 = 목록으로 (`history` 변수는 주문 단계용)
    detail.showModal();
    $('#dtScroll').scrollTop = 0;
  }
  // 12/19 확대 보기 (공구만): 오른쪽 아래 돋보기 버튼 눌렀을 때만. 두 손가락 확대·두 번 탭 확대·드래그 이동 (shop.html과 같은 방식)
  const ZBTN = '<button type="button" class="zbtn" id="zBtn" aria-label="사진 확대"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21M10.5 7.5v6M7.5 10.5h6"/></svg></button>';
  const Z = { s: 1, fit: 0, d0: 0, s0: 1, tap: 0 };
  const zv = $('#zv'), zi = $('#zi');
  function zSet(s, cx, cy) {
    s = Math.max(1, Math.min(5, s));
    const fx = (zv.scrollLeft + cx - zi.offsetLeft) / zi.offsetWidth;
    const fy = (zv.scrollTop + cy - zi.offsetTop) / zi.offsetHeight;
    Z.s = s;
    zi.style.width = Z.fit * s + 'px';
    zv.scrollLeft = fx * zi.offsetWidth + zi.offsetLeft - cx;
    zv.scrollTop = fy * zi.offsetHeight + zi.offsetTop - cy;
  }
  function zFit() {
    if (!zi.naturalWidth) return;
    Z.fit = Math.min(innerWidth, innerHeight * zi.naturalWidth / zi.naturalHeight);
    Z.s = 1;
    zi.style.width = Z.fit + 'px';
  }
  function zOpen(src) { zi.style.width = ''; zi.onload = zFit; zi.src = src; zv.classList.add('on'); }
  const zClose = () => { zv.classList.remove('on'); zi.removeAttribute('src'); };
  const zDist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  zv.addEventListener('touchstart', e => { if (e.touches.length === 2) { Z.d0 = zDist(e.touches); Z.s0 = Z.s; } }, { passive: true });
  zv.addEventListener('touchmove', e => {
    if (e.touches.length !== 2 || !Z.d0) return;
    e.preventDefault();
    const t = e.touches;
    zSet(Z.s0 * zDist(t) / Z.d0, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2);
  }, { passive: false });
  zv.addEventListener('touchend', e => {
    if (e.touches.length < 2) Z.d0 = 0;
    if (e.touches.length || e.changedTouches.length !== 1) return;
    const now = Date.now(), t = e.changedTouches[0];
    if (now - Z.tap < 300) { e.preventDefault(); zSet(Z.s > 1 ? 1 : 2.5, t.clientX, t.clientY); Z.tap = 0; } else Z.tap = now;
  });
  zv.addEventListener('dblclick', e => zSet(Z.s > 1 ? 1 : 2.5, e.clientX, e.clientY));
  $('#zx').addEventListener('click', zClose);
  addEventListener('resize', () => { if (zv.classList.contains('on')) zFit(); });
  $('#dtMedia').addEventListener('click', e => {
    if (!e.target.closest('#zBtn') || !dt) return;
    const sl = $('#dtMedia .gslide');
    const i = sl ? Math.round(sl.scrollLeft / sl.clientWidth) : 0;
    zOpen(photosOf(dt)[i] || photosOf(dt)[0]);
  });
  // 12/28 사이즈표: sizes[].dim = [[항목, 값]] (cm)
  const dimsOf = p => (hasSizes(p) ? p.sizes.filter(z => Array.isArray(z.dim) && z.dim.length) : []);
  function openSizeTable() {
    const zs = dimsOf(dt), ls = [...new Set(zs.flatMap(z => z.dim.map(d => d[0])))];
    $('#szBody').innerHTML = `<table><tr><th>사이즈</th>${ls.map(l => `<th>${esc(l)}</th>`).join('')}</tr>${zs.map(z =>
      `<tr${z.size === dtSize ? ' class="on"' : ''}><th>${esc(z.size)}</th>${ls.map(l => `<td>${esc((z.dim.find(d => d[0] === l) || [])[1] || '-')}</td>`).join('')}</tr>`).join('')}</table>`;
    $('#szDlg').showModal();
  }
  $('#szDlg').addEventListener('click', e => { if (e.target === e.currentTarget || e.target.closest('[data-szx]')) $('#szDlg').close(); });
  // 12/31 shop01: 사이즈가 1개뿐이면 자동 선택. 컬러는 1개여도 구매자가 눌러야 주문 가능
  function s01One() {
    if (!S01) return;
    if (hasSizes(dt) && dt.sizes.length === 1) dtSize = dt.sizes[0].size;
    if (noColor(dt)) dtColor = dt.colors[0];
  }
  // 12/29 shop01: 상세 맨 아래 상품 정보 (컬러·사이즈·실측). 없는 정보는 표시 안 함
  function s01Info(p) {
    let box = $('#dtInfoTb');
    if (!box) { $('#dtDetails').insertAdjacentHTML('afterend', '<section id="dtInfoTb" class="s01info"></section>'); box = $('#dtInfoTb'); }
    const zs = dimsOf(p), ls = [...new Set(zs.flatMap(z => z.dim.map(d => d[0])))];
    const rows = hasSizes(p) && !noSize(p) ? [['사이즈', p.sizes.map(z => z.size).join(', ')]] : [];  // 1/1 사이즈는 상세에도 표시, 컬러는 주문하기 창에만
    const isMat = /^(소재|겉감|안감|배색|충전재): (.+)$/, ml = String(p.s01_memo || '').split('\n').map(x => x.trim()).filter(Boolean);
    ml.forEach(x => { const m = x.match(isMat); if (m) rows.push([m[1], m[2]]); });  // 12/31 소재 = 상품 정보 줄
    const memo = ml.filter(x => !isMat.test(x)).join('\n');  // 표로 바꾸지 못한 글자 = 그대로 표시
    box.hidden = !rows.length && !zs.length && !memo;  // 1/1 실측표만 있어도 표시
    box.innerHTML = '<h3>상품 정보</h3><dl>' + rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('') + '</dl>'
      + (zs.length ? `<div class="tw"><table><caption>실측 사이즈 (단위 cm)</caption><tr><th scope="col">사이즈</th>${ls.map(l => `<th scope="col">${esc(l)}</th>`).join('')}</tr>${zs.map(z =>
        `<tr><th scope="row">${esc(z.size)}</th>${ls.map(l => `<td>${esc((z.dim.find(d => d[0] === l) || [])[1] || '-')}</td>`).join('')}</tr>`).join('')}</table></div><p>측정 방법에 따라 1~2cm 내외 오차가 있을 수 있습니다</p>` : '')
      + (memo ? `<div class="memo">${esc(memo)}</div>` : '');
  }
  function renderDetail() {
    const p = dt;
    if (S01) s01Info(p);
    const same = hasSizes(p) && p.sizes.every(z => sizePrice(p, z.size) === minPrice(p));
    $('#dtPrice').textContent = dtSize ? won(sizePrice(p, dtSize)) : priceLabel(p);
    renderGbBox(p);
    $('#dtSizeSec').hidden = !hasSizes(p) || noSize(p);
    const dz = dimsOf(p), dOn = dz.find(z => z.size === dtSize);
    $('#dtDim').hidden = S01 || !dOn;
    $('#dtDim').textContent = !dOn ? '' : S01 ? [dtSize, ...dOn.dim.map(d => d.join(' '))].join(' · ') + 'cm' : dOn.dim.map(d => d.join(' ')).join(' · ') + ' cm';
    $('#dtSizes').innerHTML = hasSizes(p) ? p.sizes.map(z => `<button class="btn chip${z.size === dtSize ? ' on' : ''}" data-size="${esc(z.size)}"${noCombo(p, z.size, dtColor) ? ' disabled' : ''}>${esc(z.size)}${same ? '' : `<small>${won(sizePrice(p, z.size))}</small>`}</button>`).join('') + (dz.length && !S01 ? '<button type="button" class="lbtn" data-szt>사이즈표</button>' : '') : '';
    $('#dtColorSec').hidden = !colorsOf(p).length || noColor(p);
    $('#dtColors').innerHTML = colorsOf(p).map(c => `<button class="btn chip${c === dtColor ? ' on' : ''}" data-color="${esc(c)}"${hasSizes(p) && p.sizes.every(z => noCombo(p, z.size, c)) ? ' disabled' : ''}>${esc(colorTxt(c))}</button>`).join('') + labelsOf(p).map((u, i, a) => `<button type="button" class="lbtn" data-lb="${i}" aria-label="컬러표 사진 크게 보기">컬러표${a.length > 1 ? i + 1 : ''}</button>`).join('');
    if (S01 && hasSizes(p) && p.sizes.length === 1) $('#dtSizes .chip').outerHTML = `<span class="one">${esc(dtSize)}</span>`;
    const sel = [hasSizes(p) && !noSize(p) ? dtSize || '사이즈 미선택' : '', colorsOf(p).length && !noColor(p) ? colorTxt(dtColor) || '컬러 미선택' : ''].filter(Boolean);
    $('#dtSel').hidden = !sel.length;
    $('#dtSel').textContent = '선택: ' + sel.join(' / ');
    const out = soldOut(p) || dtEnd;
    $('#dtSold').hidden = !soldOut(p);
    $('#dtAdd').disabled = out;
    $('#dtAdd').hidden = askPrice(p);
    $('#dtOrder').disabled = out;
    $('#dtOrder').classList.toggle('ask', !out && askPrice(p));  // 문의형: 테두리 버튼
    $('#dtOrder').dataset.ptype = p.ptype || '라이브';
    // 12/29 옵션을 모두 고르기 전 = 연회색 버튼 (누르면 고를 칸 안내)
    const need = !out && !askPrice(p) && ((hasSizes(p) && !dtSize) || (colorsOf(p).length > 0 && !dtColor));
    $('#dtOrder').classList.toggle('wait', need);
    $('#dtOrder').textContent = dtEnd ? '판매 종료' : out ? '품절' : askPrice(p) ? '문의하기' : need ? (colorsOf(p).length && !dtColor ? '컬러를 선택해 주세요' : '사이즈를 선택해 주세요') : '주문하기';
    if (S01) s01Bar(p, out);
  }
  // 12/19 공구 정보 박스 3줄: 공구가 / 기간(+남은 시간) / 배송
  function renderGbBox(p) {
    $('#dtGb').hidden = true;  // 12/28 정보 박스 대신 하단에 상품명·가격 고정
    $('#dtPin').hidden = false;
    $('#dtShip').hidden = S01 || ptypeOf(p) !== '전시' || askPrice(p);  // 12/30 바로배송만 발송 기간 표시, 1/1 shop01은 표시 안 함
    $('#dtShip').textContent = SHIP_Q;
    $('#dtTrack').hidden = S01 || ptypeOf(p) !== '공구' || !store.get('track', null);
    const due = dueOf(p);
    $('#dtDue').hidden = !due;
    $('#dtDue').classList.toggle('today', !!due && due.today);
    $('#dtDue').textContent = !due ? '' : due.today ? due.when + ' · ' + due.left : due.txt;
    if (S01) s01Line(p);
    $('#dtPinName').textContent = showName(p); $('#dtPinPrice').textContent = dtSize && !(S01 && askPrice(p)) ? won(sizePrice(p, dtSize)) : priceLabel(p);
  }
  // 12/31 shop01 상세: 가격 아래 [마감] 1줄, 위쪽 [문의하기] [공유]
  function s01Line(p) {
    const due = s01Due(p);
    $('#s01Due').hidden = !due;
    $('#s01Due').classList.toggle('today', !!due && !!due.today);
    if (due && $('#s01Due').textContent !== due.txt) $('#s01Due').textContent = due.txt;
    const h = `<small class="s01due${due && due.today ? ' today' : ''}">${dtEnd ? '판매 종료' : due ? esc(due.txt) : ''}</small>`;
    if ($('#s01HeadLine').innerHTML !== h) $('#s01HeadLine').innerHTML = h;
  }
  // 12/31-5 shop01 휴대폰: 하단 = 가격 + [주문하기] 1줄, 옵션은 누를 때 올라오는 창. PC(1024px 이상)는 오른쪽 고정 그대로
  const s01Opts = p => (colorsOf(p).length > 0 && !noColor(p)) || (hasSizes(p) && p.sizes.length > 1);  // 고를 옵션이 있는 상품
  function s01Bar(p, out) {
    const ask = askPrice(p), opt = s01Opts(p), price = $('#dtPinPrice').textContent;
    $('#s01HeadName').textContent = showName(p); $('#s01HeadPrice').textContent = priceLabel(p);
    $('#s01Price').textContent = $('#s01ShPrice').textContent = price;
    $('#s01Add').hidden = opt || ask || out;
    $('#s01Open').disabled = out;
    $('#s01Open').textContent = dtEnd ? '판매 종료' : out ? '품절' : ask ? '문의하기' : '주문하기';
    if (out) s01Sheet(false);
  }
  // 옵션 창 열기·닫기. 휴대폰 뒤로가기 = 옵션 창 먼저 닫기 (방문 기록 1칸 사용)
  let optBack = false, afterBack = null;
  function s01Sheet(on) {
    if (on === detail.classList.contains('opt') || (on && optBack)) return;
    detail.classList.toggle('opt', on);
    if (on) window.history.pushState({ detail: true, opt: true }, '');
    else if ((window.history.state || {}).opt) { optBack = true; window.history.back(); }
  }
  // 카톡 문의 = 새 창 (막히면 현재 창)
  function openCs() { const w = window.open(C.CS_URL, '_blank'); if (w) w.opener = null; else location.href = C.CS_URL; }
  let addedT;
  function s01Added() {
    $('#s01Added').hidden = false;
    clearTimeout(addedT);
    addedT = setTimeout(() => { $('#s01Added').hidden = true; }, 6000);
  }
  if (S01) {
    $('#dtMedia').insertAdjacentHTML('afterend', '<div class="s01head"><span id="s01HeadName"></span><strong id="s01HeadPrice"></strong><div id="s01HeadLine"></div></div>');
    detail.insertAdjacentHTML('beforeend', '<div class="s01bar"><strong id="s01Price"></strong><button type="button" class="btn" id="s01Add">담기</button><button type="button" class="btn primary" id="s01Open">주문하기</button></div><div class="s01dim" id="s01Dim"></div><div class="s01sheet" id="s01SheetBox"><div class="s01sh"><strong id="s01ShPrice"></strong><button type="button" id="s01ShX" aria-label="닫기">×</button></div></div><div class="s01added" id="s01Added" role="status" hidden><span>담기 완료</span><button type="button" id="s01Cart">장바구니 보기</button></div>');
    $('#s01SheetBox').append($('.dt-opts'), $('.dt-bar'));
    $('#dtAdd').textContent = '담기';
    $('#s01Open').onclick = () => { if (s01Opts(dt) && !askPrice(dt)) s01Sheet(true); else $('#dtOrder').click(); };
    $('#s01Add').onclick = () => $('#dtAdd').click();
    $('#s01ShX').onclick = $('#s01Dim').onclick = () => s01Sheet(false);
    $('#s01Cart').onclick = () => { detail.close(); openOrder(); };
    $('#dtPin').insertAdjacentHTML('beforeend', '<div class="s01line"><small id="s01Due" hidden></small></div>');
    $('#dtTrack').insertAdjacentHTML('beforebegin', '<span class="s01act"><button type="button" id="s01Ask">문의하기</button><button type="button" id="s01Share">공유</button></span>');
    $('#s01Ask').onclick = async () => {
      await copy(askText('상품 문의', [{ p: dt, size: dtSize, color: dtColor }]));
      toast('상품정보 복사 완료 · 카톡 창에 붙여넣기');
      openCs();
    };
    $('#s01Share').onclick = async () => {
      const url = productUrl(dt.id);
      if (navigator.share) {
        try { return await navigator.share({ title: showName(dt) || 'SHOP', url }); } catch (e) { if (e.name === 'AbortError') return; }
      }
      await copy(url);
      toast('상품 링크 복사 완료');
    };
    setInterval(() => {  // 마감 당일 남은 시간 = 1초마다
      if (!detail.open || !dt || dtEnd || !s01End(dt)) return;
      if (s01End(dt) <= nowMs()) { dtEnd = true; return renderDetail(); }
      s01Line(dt);
    }, 1000);
    addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') e.preventDefault(); });  // 페이지 저장 막기
  }
  let dayNo = kstDayNo(nowMs());
  // 1분마다: 공구 상세 남은 시간 갱신, 마감 지난 공구는 목록에서 빼기
  setInterval(() => {
    if (detail.open && dt && ptypeOf(dt) === '공구' && !dtEnd) {
      if (S01 && dt.end_at && new Date(dt.end_at).getTime() <= nowMs()) { dtEnd = true; renderDetail(); } else if (dt.end_at && new Date(dt.end_at).getTime() <= nowMs()) { detail.close(); toast('마감된 공구입니다'); } else renderGbBox(dt);
    }
    const before = products.length;
    allProducts = allProducts.filter(p => !(ptypeOf(p) === '공구' && p.end_at && new Date(p.end_at).getTime() <= nowMs()));
    split();
    if (products.length !== before || (S01 && dayNo !== kstDayNo(nowMs()))) render(); else renderDue();  // 자정 = 마감 표시 갱신
    dayNo = kstDayNo(nowMs());
  }, 6e4);
  // 목록 갱신 시 상세도 최신 상태로 (선택한 옵션이 사라졌으면 선택 해제)
  function refreshDetail() {
    if (!detail.open) return;
    const p = site.find(x => x.id === dt.id);
    if (!p && S01) { dtEnd = true; return renderDetail(); }
    if (!p) { detail.close(); return toast('판매 종료된 상품입니다'); }
    dt = p;
    dtEnd = false;
    if (dtSize && !(hasSizes(p) && p.sizes.some(z => z.size === dtSize))) dtSize = '';
    if (dtColor && !colorsOf(p).includes(dtColor)) dtColor = '';
    if (noCombo(p, dtSize, dtColor)) dtSize = '';
    s01One();
    renderDetail();
  }
  detail.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) return detail.close();
    if (e.target.closest('#zv,#zx')) return;
    if (e.target.closest('[data-szt]')) return openSizeTable();
    const lb = e.target.closest('[data-lb]');
    if (lb) return zOpen(labelsOf(dt)[lb.dataset.lb]);
    const b = e.target.closest('[data-size],[data-color]');
    if (!b) return;
    if (b.dataset.size != null) { dtSize = b.dataset.size; $('#dtSizeSec').classList.remove('need'); }
    else { dtColor = b.dataset.color; $('#dtColorSec').classList.remove('need'); }
    if (noCombo(dt, dtSize, dtColor)) {  // 고른 사이즈가 없는 컬러 → 사이즈 다시 선택
      toast(`${colorBig(dtColor)} · ${dtSize} 사이즈는 없습니다`);
      dtSize = '';
    }
    renderDetail();
  });
  detail.addEventListener('close', () => {
    zClose();
    if ($('#szDlg').open) $('#szDlg').close();
    $('#dtDetails').innerHTML = '';  // 닫으면 아직 안 받은 세부 사진 취소
    const opt = (window.history.state || {}).opt;
    detail.classList.remove('opt');
    if (S01) $('#s01Added').hidden = true;
    if (optBack) afterBack = () => window.history.back();  // 옵션 창 기록을 지우는 중 → 끝난 뒤 이어서
    else if ((window.history.state || {}).detail) window.history.go(opt ? -2 : -1);
  });
  window.addEventListener('popstate', () => {
    if (optBack) { optBack = false; const f = afterBack; afterBack = null; if (f) f(); return; }
    if (detail.open && detail.classList.contains('opt')) return detail.classList.remove('opt');
    if (detail.open) detail.close();
  });
  detail.addEventListener('cancel', e => { if (zv.classList.contains('on')) { e.preventDefault(); zClose(); } else if (detail.classList.contains('opt')) { e.preventDefault(); s01Sheet(false); } });  // 뒤로(Esc) = 확대 먼저 닫기

  // 필수 옵션 미선택: 안내 + 빨간 테두리 + 해당 칸으로 이동
  function optionMissing() {
    const miss = colorsOf(dt).length && !dtColor ? ['#dtColorSec', '컬러를 선택해 주세요'] : hasSizes(dt) && !dtSize ? ['#dtSizeSec', '사이즈를 선택해 주세요'] : null;
    if (!miss) return false;
    $(miss[0]).classList.add('need');
    $(miss[0]).scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast(miss[1]);
    return true;
  }
  function qtyFullMsg(p) {
    return p.kind === '샘플' ? '샘플은 1인 1개까지 담을 수 있습니다' : maxQty(p) < MAX_QTY ? `남은 수량이 ${maxQty(p)}개입니다` : `같은 상품은 최대 ${MAX_QTY}개까지 담을 수 있습니다`;
  }
  $('#dtAdd').onclick = () => {
    if (askPrice(dt)) return;
    if (optionMissing()) return;
    if (productQty(dt.id) >= maxQty(dt)) return toast(qtyFullMsg(dt));
    const k = keyOf(dt.id, dtSize, dtColor);
    cart[k] = (cart[k] || 0) + 1;
    off.delete(k);
    saveCart();
    render();
    if (S01) { s01Sheet(false); return s01Added(); }  // 12/31-5 상세 유지
    detail.close();
    toast('담기 완료 · 아직 주문 전입니다');
  };
  $('#dtOrder').onclick = async () => {
    if (askPrice(dt)) {  // 상품정보 복사 후 카톡 채널로 이동
      await copy(askText('가격 문의', [{ p: dt, size: dtSize, color: dtColor }]));
      toast('상품정보 복사 완료 · 카톡 창에 붙여넣기');
      return S01 ? openCs() : setTimeout(() => { location.href = C.CS_URL; }, 900);
    }
    if (optionMissing()) return;
    orderNow(dt, dtSize, dtColor);
  };

  // ─── 요청상품 ───
  const reqDlg = $('#reqDlg');
  reqDlg.addEventListener('click', e => { if (e.target.matches('[data-close]')) reqDlg.close(); });
  // 상품명·가격 입력 + 캡처 전송 체크 시에만 담기 활성화
  const reqReady = () => { $('#reqAdd').disabled = !($('#rName').value.trim() && $('#rPrice').value && $('#rSent').checked); };
  $('#rPrice').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 9); });
  ['#rName', '#rPrice', '#rSent'].forEach(s => $(s).addEventListener('input', reqReady));
  $('#rSent').addEventListener('change', reqReady);

  $('#reqOpen').onclick = () => {
    $('#rName').value = '';
    $('#rPrice').value = '';
    $('#rSent').checked = false;
    $('#reqErr').textContent = '';
    reqReady();
    reqDlg.showModal();
  };
  $('#reqAdd').onclick = () => {
    if (reqs.length >= 10) return ($('#reqErr').textContent = '요청상품은 10개까지 담을 수 있습니다');
    reqs.push({ key: Date.now() + Math.random().toString(36).slice(2, 6), name: $('#rName').value.trim(), price: Number($('#rPrice').value) });
    saveCart();
    render();
    reqDlg.close();
    toast('요청상품을 담았습니다');
  };

  // ─── 주문 단계 ───
  function show(step, push = true) {
    const cur = [...dlg.querySelectorAll('.step')].find(s => !s.hidden);
    if (push && cur) history.push(cur.id.slice(2));
    dlg.querySelectorAll('.step').forEach(s => { s.hidden = s.id !== 's-' + step; });
    dlg.scrollTop = 0;
    // 진행 막대: 담은 상품 1 · 주문자 2 · 고객확인/배송 3 · 확인 4 (12/17-2 입금자 단계 = 확인 화면에 합침, 완료 화면은 숨김)
    const n = { cart: 1, who: 2, check: 3, addr: 3, review: 4 }[step];
    $('#progress').hidden = !n;
    if (n) { $('#progBar').style.width = (n * 25) + '%'; 
      $('#progLbl').innerHTML = ['상품', '주문자', '배송지', '확인'].map((t, i) => `<span${i === n - 1 ? ' class="on" aria-current="step"' : ''}>${t}</span>`).join(''); }
  }
  dlg.addEventListener('click', e => {
    if (e.target.matches('[data-back]')) show(history.pop() || 'cart', false);
    if (e.target.matches('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => {
    if (!$('#s-done').hidden) {
      st = { found: null, needAddr: false, needCC: false };
      ['#fZip', '#fAddr', '#fDetail', '#fCC'].forEach(s => { $(s).value = ''; });
      $('#fTerms').checked = false;
      $('#fMatch').checked = false;
      sendReady();
    }
  });

  // 12/29 장바구니: 체크한 상품만 주문. 삭제 = 선택삭제·전체삭제. 12/30 접수 OFF인 라이브 상품 = 체크 불가, 장바구니에 유지
  function renderCart() {
    const list = items(), open = openItems(), on = picked();
    $('#cartTools').hidden = !list.length;
    $('#ckAll').checked = !!open.length && on.length === open.length;
    $('#ckTxt').textContent = `전체선택 (${on.length}/${open.length})`;
    $('#rmSel').disabled = !on.length;
    $('#cartList').innerHTML = list.map(p => {
      const opt = [p.hs ? '' : p.size, p.hc ? '' : colorBig(p.color)].filter(Boolean).join(' / ');
      return `<li class="ci${p.closed ? ' shut' : ''}"><label class="ckb"><input type="checkbox" data-ck="${esc(p.key)}" aria-label="${esc(p.base || '상품')} 선택"${p.closed ? ' disabled' : off.has(p.key) ? '' : ' checked'}></label>
      ${p.img ? `<img class="thumb" src="${esc(p.img)}" alt="">` : '<span class="thumb"></span>'}
      <div class="cn"><div class="nm">${esc(p.base)}</div>${opt ? `<div class="op">${esc(opt)}</div>` : ''}
      ${p.closed ? `<div class="op">접수 시간 아님 <button type="button" data-rm="${esc(p.key)}">삭제</button></div>` : ''}
      <div class="cr">${!p.closed && (p.qty > 1 || p.max > 1) ? `<span class="qty"><button type="button" data-dec="${esc(p.key)}" aria-label="수량 줄이기"${p.qty <= 1 ? ' disabled' : ''}>−</button><b>${p.qty}</b><button type="button" data-inc="${esc(p.key)}" aria-label="수량 늘리기"${p.qty >= p.max ? ' disabled' : ''}>+</button></span>` : '<span></span>'}<span class="pr">${won(p.price * p.qty)}</span></div></div></li>`;
    }).join('') || '<li class="none">담은 상품이 없습니다</li>';
    $('#cartSum').textContent = won(sum(on));
    $('#toWho').disabled = !on.length;
  }
  $('#cartList').addEventListener('change', e => {
    const k = e.target.dataset.ck;
    if (k == null) return;
    if (e.target.checked) off.delete(k); else off.add(k);
    // 목록을 다시 그리지 않고 합계만 변경 (누른 칸 유지)
    const open = openItems(), on = picked();
    $('#ckAll').checked = on.length === open.length;
    $('#ckTxt').textContent = `전체선택 (${on.length}/${open.length})`;
    $('#rmSel').disabled = $('#toWho').disabled = !on.length;
    $('#cartSum').textContent = won(sum(on));
  });
  $('#ckAll').addEventListener('change', e => {
    off.clear();
    if (!e.target.checked) items().forEach(p => off.add(p.key));
    renderCart();
  });
  function removeItems(list, msg) {
    if (!list.length || !confirm(msg)) return;
    list.forEach(p => { delete cart[p.key]; off.delete(p.key); });
    reqs = reqs.filter(r => !list.some(p => p.key === r.key));
    saveCart();
    render();
    renderCart();
  }
  $('#rmSel').onclick = () => { const l = picked(); removeItems(l, `선택한 상품 ${l.length}개를 삭제할까요?`); };
  $('#rmAll').onclick = () => removeItems(items(), '담은 상품을 모두 삭제할까요?');
  $('#cartList').addEventListener('click', e => {
    const b = e.target.closest('[data-rm],[data-inc],[data-dec]');
    if (!b) return;
    if (b.dataset.inc) {
      const it = items().find(x => x.key === b.dataset.inc);
      if (it && it.qty < it.max) cart[b.dataset.inc] += 1;
    }
    else if (b.dataset.dec) cart[b.dataset.dec] = Math.max(cart[b.dataset.dec] - 1, 1);
    else delete cart[b.dataset.rm];
    saveCart();
    render();
    renderCart();
  });

  function openOrder() {
    history = [];
    renderCart();
    show('cart', false);
    dlg.showModal();
    if (document.activeElement) document.activeElement.blur();  // 열자마자 체크칸에 테두리가 생기지 않게
  }
  $('#orderBtn').onclick = openOrder;
  // 12/31 shop01: 컬러·사이즈를 적지 않은 상품이 있으면 주문자 정보 입력 전에 안내 1회 (같은 주문은 다시 묻지 않음)
  let noteKey = '';
  function s01Note() {
    const list = [...new Map(picked().filter(p => p.hs || p.hc).map(p => [p.id, p])).values()], key = list.map(p => p.id).join();
    if (!list.length || key === noteKey) return show('who');
    let d = $('#s01NoteDlg');
    if (!d) {
      document.body.insertAdjacentHTML('beforeend', '<dialog id="s01NoteDlg" aria-labelledby="s01NoteT"><h3 id="s01NoteT">주문 전 확인해 주세요</h3><div class="nb"><p>사진과 같은 상품으로 보내드립니다.</p><ul></ul><p class="sm">화면에 따라 색상이 조금 다르게 보일 수 있습니다.<br>컬러·사이즈가 궁금하시면 주문 전에 문의해 주세요.</p></div><div class="actions"><button type="button" class="btn" data-ask>문의하기</button><button type="button" class="btn primary" data-ok>확인했어요, 주문하기</button></div></dialog>');
      d = $('#s01NoteDlg');
      d.addEventListener('click', e => { if (e.target === d) d.close(); });
    }
    d.querySelector('ul').innerHTML = list.map(p => `<li>${p.img ? `<img src="${esc(p.img)}" alt="">` : ''}<div>${p.base ? `<b>${esc(p.base)}</b>` : ''}<b>${won(p.price)}</b>${p.hc ? '<span>컬러: 사진과 같은 컬러</span>' : ''}${p.hs ? '<span>사이즈: 프리사이즈</span>' : ''}</div></li>`).join('');
    d.querySelector('[data-ok]').onclick = () => { noteKey = key; d.close(); show('who'); };
    d.querySelector('[data-ask]').onclick = async () => {
      await copy(askText('상품 문의', list.map(p => ({ p: cartProduct(p.id) || { id: p.id, name: p.base || '' } }))));
      toast('상품정보 복사 완료 · 카톡 창에 붙여넣기');
      openCs();
    };
    d.showModal();
    d.querySelector('[data-ok]').focus({ preventScroll: true });
  }
  $('#toWho').onclick = () => (S01 ? s01Note() : show('who'));

  $('#fName').addEventListener('input', () => { $('#fDep').value = ''; });  // 주문자 바뀌면 입금자명 다시 채움
  $('#fPhone').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 11); });
  $('#fCC').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^P0-9]/g, ''); });
  $('#fZip').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, '').slice(0, 5); });

  const v = s => $(s).value.trim();

  $('#toLookup').onclick = async () => {
    const err = $('#whoErr');
    err.textContent = '';
    if (!v('#fName')) return (err.textContent = '주문자 이름을 입력해 주세요');
    if (!/^01\d{9}$/.test(api.normPhone(v('#fPhone')))) return (err.textContent = '전화번호 11자리를 입력해 주세요');
    const btn = $('#toLookup');
    btn.disabled = true;
    try {
      const res = await api.lookupBuyer(v('#fName'), v('#fPhone'));
      if (res.found) {
        st.found = res;
        $('#maskInfo').innerHTML = `
          <div><dt>이름</dt><dd>${esc(v('#fName'))}</dd></div>
          <div><dt>우편번호</dt><dd>${esc(res.zipcode) || '-'}</dd></div>
          <div><dt>주소</dt><dd>${esc(res.address) || '-'}</dd></div>
          <div><dt>통관부호</dt><dd>${esc(res.customs_code) || '미등록'}</dd></div>`;
        show('check');
      } else {
        st = { found: null, needAddr: true, needCC: true };
        openAddr('신규 고객 배송 정보');
      }
    } catch (e) {
      err.textContent = '조회 실패: ' + e.message;
    } finally {
      btn.disabled = false;
    }
  };

  $('#checkYes').onclick = () => {
    st.needAddr = false;
    st.needCC = !st.found.has_customs;
    if (st.needCC) openAddr('통관부호 등록');
    else openPay();
  };
  // 수정: 등록된 배송지·통관부호를 채운 상태로 열기 → 주문 시 고객DB 최신 값으로 덮어씀
  $('#checkNo').onclick = () => {
    st.needAddr = true;
    st.needCC = true;
    $('#fZip').value = st.found.zipcode || '';
    $('#fAddr').value = st.found.address || '';
    $('#fDetail').value = '';
    $('#fCC').value = st.found.customs_code || '';
    openAddr('배송 정보 수정');
  };

  function openAddr(title) {
    $('#addrTitle').textContent = title;
    $('#addrFields').hidden = !st.needAddr;
    $('#ccFields').hidden = !st.needCC;
    $('#addrErr').textContent = '';
    if (st.needAddr) loadPost();
    show('addr');
  }

  // 12/29 주소 검색 스크립트 = 배송지 칸을 열 때만 받음
  let postJs = null;
  const loadPost = () => postJs || (postJs = new Promise(res => {
    const s = document.createElement('script');
    s.src = 'https://t1.daumcdn.net/mapjsapi/bundle/postcode/prod/postcode.v2.js';
    s.onload = () => res();
    s.onerror = () => { postJs = null; res(); };
    document.head.appendChild(s);
  }));
  $('#addrSearch').onclick = async () => {
    await loadPost();
    if (!(window.daum && window.daum.Postcode)) return toast('주소 검색을 불러오지 못했습니다. 직접 입력해 주세요');
    const box = $('#postcodeBox');
    box.hidden = false;
    box.innerHTML = '';
    new window.daum.Postcode({
      width: '100%',
      height: '100%',
      oncomplete: d => {
        $('#fZip').value = d.zonecode;
        $('#fAddr').value = d.roadAddress || d.jibunAddress;
        box.hidden = true;
        $('#fDetail').focus();
      },
    }).embed(box);
  };

  $('#toPay').onclick = () => {
    const err = $('#addrErr');
    err.textContent = '';
    if (st.needAddr) {
      if (!/^\d{5}$/.test(v('#fZip'))) return (err.textContent = '우편번호 5자리를 입력해 주세요');
      if (!v('#fAddr')) return (err.textContent = '주소를 입력해 주세요');
    }
    if (st.needCC && !/^P\d{12}$/.test(v('#fCC'))) return (err.textContent = '통관부호는 P + 숫자 12자리입니다');
    openPay();
  };

  // 12/17-2 입금자 화면 없음: 입금자명 기본 = 주문자명 → 바로 최종 확인
  function openPay() {
    if (!v('#fDep')) $('#fDep').value = v('#fName');
    $('#depFields').hidden = v('#fDep') === v('#fName');
    $('#depToggle').hidden = !$('#depFields').hidden;
    openReview();
  }
  $('#depToggle').onclick = () => { $('#depFields').hidden = false; $('#depToggle').hidden = true; $('#fDep').focus(); };
  $('#fDep').addEventListener('input', () => {
    const dd = $('#depVal');
    if (dd) dd.textContent = v('#fDep') || '-';
  });

  const fullAddr = () => [v('#fAddr'), v('#fDetail')].filter(Boolean).join(' ');

  // 12/27 공구 주문 확인·완료: 상품별 사진(라벨 사진 우선, 자르지 않음) + 컬러 번호·사이즈·수량 크게. 같은 상품은 사진 1번만
  // 12/30 배송 방법별 묶음(바로배송·해외배송). 둘 다 있으면 묶음마다 소계
  const SHIP_Q = '입금 후 1~2일 이내 발송 (영업일 기준)', SHIP_O = '해외배송 2~4주 소요';
  function bigGroups(list) {
    const q = list.filter(p => p.quick), o = list.filter(p => !p.quick), both = q.length && o.length;
    return [[q, `바로배송 <small>${SHIP_Q}</small>`], [o, SHIP_O]].filter(([l]) => l.length).map(([l, t]) =>
      `<li class="shipg"><b>${t}</b>${both ? `<span>${won(sum(l))}</span>` : ''}</li>${bigItems(l)}`).join('');
  }
  // 12/31-5 shop01 주문 확인·완료: 작은 사진 + 상품명 + 옵션·수량 + 금액만
  const s01Rows = list => list.map(p => {
    const o = [p.color && !p.hc && colorBig(p.color), p.size && !p.hs && p.size, p.qty + '개'].filter(Boolean).map(esc).join(' · ');
    return `<li class="s01r">${p.img ? `<img src="${esc(p.img)}" alt="">` : ''}<div>${p.base ? `<span>${esc(p.base)}</span>` : ''}<b>${o}</b></div><b>${won(p.price * p.qty)}</b></li>`;
  }).join('');
  if (S01) {
    ['#reviewList', '#reviewGb'].forEach(s => $('#reviewInfo').before($(s)));
    $('#reviewInfo').before($('#s-review .total'));
    $('#fTerms').nextElementSibling.textContent = '[필수] 주문 내용과 아래 안내를 확인했으며 동의합니다.';
    $('#noticeBox').insertAdjacentHTML('beforebegin', '<p class="s01ret">단순 변심 반품 시 해외 왕복 배송비 구매자 부담</p>');
    $('#fNick').hidden = true; $('label[for=fNick]').hidden = true;  // 방송 닉네임 = 라이브 주문만
    $('#doneBank').prepend($('#doneSum').closest('.row'));
    $('#doneBank').after($('#doneInfo'));
    $('#doneBank').insertAdjacentHTML('beforebegin', '<p class="err" id="s01Miss"></p>');
    $('#s-done .actions').insertAdjacentHTML('afterbegin', '<a class="btn" href="/order?s=shop01">주문조회</a>');
  }
  function bigItems(list) {
    const groups = [];
    list.forEach(p => {
      const g = groups.find(x => x.id === p.id);
      if (g) g.rows.push(p); else groups.push({ id: p.id, labels: p.labels || [], img: p.img, base: p.base, rows: [p] });
    });
    return groups.map(g => {
      const ph = g.labels.length ? g.labels : [g.img].filter(Boolean);
      return `<li class="big">${ph.length ? `<div class="lbls${g.labels.length ? '' : ' one'}">${ph.map(u => `<img src="${esc(u)}" alt="">`).join('')}</div>` : ''}
        <div class="bn">${esc(g.base)}</div>
        ${g.rows.map(x => (x.hs || x.hc ? { ...x, size: x.hs ? '' : x.size, color: x.hc ? '' : x.color } : x)).map(p => `<div class="bo"><div>${p.color || p.size ? `<strong>${esc(colorBig(p.color) || p.size)}</strong>` : ''}<span>${p.color && p.size ? esc(p.size) + ' · ' : ''}수량 ${p.qty}개</span>${p.no ? `<em>주문번호 ${esc(p.no)}</em>` : ''}</div><b>${won(p.price * p.qty)}</b></div>`).join('')}</li>`;
    }).join('');
  }

  // 12/30 확인한 내역과 보내는 내역이 다르면(품절·접수 종료·가격 변경) 전송하지 않고 다시 확인
  let reviewKey = '';
  const keyOfList = list => list.map(p => [p.key, p.qty, p.price].join(':')).join(',');
  function reReview(msg) {
    if (picked().length) openReview(); else { renderCart(); show('cart', false); return toast(msg); }
    history.pop();  // 같은 화면을 다시 연 것이므로 이전 단계 기록은 1번만
    $('#sendErr').textContent = msg;
  }
  function openReview() {
    const err = $('#sendErr');
    err.textContent = '';
    const list = picked();
    if (!list.length) return (err.textContent = '담은 상품이 없습니다');
    reviewKey = keyOfList(list);
    const addr = st.needAddr ? `(${v('#fZip')}) ${fullAddr()}` : `${st.found.zipcode} ${st.found.address}`;
    const rows = [
      ['주문자', v('#fName')],
      ['전화번호', phoneDash(api.normPhone(v('#fPhone')))],
      ['닉네임', v('#fNick') || '-'],
      ['고객구분', st.found ? '기존' : '신규'],
      ['배송지', addr + (st.needAddr && st.found ? ' (변경)' : '')],
      ['입금자명', v('#fDep')],
    ];
    $('#reviewInfo').innerHTML = rows.filter(r => !S01 || !['닉네임', '고객구분'].includes(r[0])).map(([k, val]) => `<div><dt>${k}</dt><dd${k === '입금자명' ? ' id="depVal"' : ''}>${esc(val)}</dd></div>`).join('');
    $('#reviewList').innerHTML = S01 ? s01Rows(list) : bigGroups(list);
    $('#reviewSum').textContent = won(sum(list));
    $('#reviewGb').hidden = !(list.some(p => p.quick) && list.some(p => !p.quick));  // 섞어 담은 주문만
    const colored = list.filter(p => p.color);
    $('#matchBox').hidden = S01 || !colored.length;  // 12/31-5 shop01 = 필수 동의 1개로 통합
    $('#matchTxt').textContent = colored.length && colored.every(p => p.labels.length && isNum(p.color)) ? '사진의 번호와 주문한 번호가 같습니다' : '주문한 컬러·사이즈·수량이 맞습니다';
    $('#fMatch').checked = false;
    sendReady();
    show('review');
  }

  // 주문 안내: 한 줄 = 항목 1개, "제목: 내용" → 제목 굵게, "개인정보처리방침"은 링크
  function renderNotice() {
    $('#noticeList').innerHTML = notice.text.split('\n').map(l => l.trim()).filter(Boolean).map(l => {
      const i = l.indexOf(':');
      const html = i > 0 ? `<b>${esc(l.slice(0, i))}</b>: ${esc(l.slice(i + 1).trim())}` : esc(l);
      return `<li>${html.replace(/개인정보처리방침/g, '<a href="privacy.html" target="_blank">개인정보처리방침</a>')}</li>`;
    }).join('');
  }
  // 12/27 공구 컬러 상품: 번호 확인 체크도 필수
  function sendReady() { $('#send').disabled = !($('#fTerms').checked && ($('#matchBox').hidden || $('#fMatch').checked)); }
  ['#fTerms', '#fMatch'].forEach(s => $(s).addEventListener('change', sendReady));

  $('#send').onclick = async () => {
    const btn = $('#send');
    $('#sendErr').textContent = '';
    if (!v('#fDep')) {
      $('#depFields').hidden = false; $('#depToggle').hidden = true;
      return ($('#sendErr').textContent = '입금자명을 입력해 주세요');
    }
    if (keyOfList(picked()) !== reviewKey) return reReview('담은 상품이 바뀌었습니다. 금액을 다시 확인해 주세요');
    btn.disabled = true;
    let buyer = null;
    if (st.needAddr) buyer = { zipcode: v('#fZip'), address: fullAddr() };
    if (st.needCC) buyer = { ...(buyer || {}), customs_code: v('#fCC') };
    const all = picked(), lines = all.filter(p => !p.req), asked = all.filter(p => p.req);
    try {
      const res = await api.submitOrder({
        p_name: v('#fName'),
        p_phone: v('#fPhone'),
        p_nickname: v('#fNick'),
        p_depositor: v('#fDep'),
        p_items: lines.map(p => ({ id: p.id, qty: p.qty, size: p.size || null, color: p.color || null })),
        p_buyer: buyer,
        p_requests: asked.map(r => ({ name: r.name, price: r.price })),
        p_agree_ver: notice.ver,
      });
      const sent = [...new Map(lines.map(p => [p.id, p.base]))];  // [[상품ID, 이름]]
      lastLines = lines;
      if (lines.some(p => p.gb)) store.set('track', { n: v('#fName'), p: v('#fPhone') });  // 12/28 이 휴대폰의 주문조회 자동 입력
      lines.forEach(p => { delete cart[p.key]; });  // 체크 해제한 상품은 장바구니에 남김
      reqs = reqs.filter(r => !asked.some(p => p.key === r.key));
      saveCart();
      await refresh();
      showDone(res, sent);
    } catch (e) {
      if (/접수 시간이 아닙니다/.test(e.message)) {  // 작성 중 라이브 접수 종료: 라이브 상품만 빼고 다시 확인
        await refresh();
        return reReview('라이브 접수가 끝나 라이브 상품을 제외했습니다. 금액을 다시 확인해 주세요');
      }
      $('#sendErr').textContent = '전송 실패: ' + e.message;
      if (/주문 안내가 변경/.test(e.message)) { $('#noticeBox').open = true; refresh(); }
    } finally {
      sendReady();
    }
  };

  // 11/22 주문 완료 thanku (결과창 열릴 때만 로드 · 2회 재생 3000ms×2 뒤 정지본 · reduced-motion = 정지본만)
  function thanku() {
    const im = new Image(120, 120);
    im.className = 'thx'; im.alt = '감사합니다'; im.decoding = 'async';
    const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    im.src = 'img/thanku.webp';
    // 2회 재생 뒤(reduced-motion = 로드 즉시) 현재 프레임을 캔버스로 고정해 정지
    const freeze = () => { try { const c = document.createElement('canvas'); c.width = c.height = 120; c.className = 'thx'; c.style.animation = 'none'; c.getContext('2d').drawImage(im, 0, 0, 120, 120); im.replaceWith(c); } catch (e) {} };
    if (rm) im.onload = freeze; else setTimeout(freeze, 350 + 6000);
    return im;
  }
  let lastLines = [];  // 12/27 방금 보낸 주문 (완료 화면 사진·번호 표시)
  const kstTxt = ms => { const d = kd(ms), z = n => String(n).padStart(2, '0'); return `${d.getUTCFullYear()}.${z(d.getUTCMonth() + 1)}.${z(d.getUTCDate())} ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}`; };
  function showDone(res, sent) {
    const sold = res.sold_out || [];
    const ordered = new Set(res.orders.map(o => o.product_id));
    const missing = sent.filter(([id, name]) => !ordered.has(id) && !sold.includes(name)).length;
    const done = res.orders.map(o => {
      const l = lastLines.find(x => x.id === o.product_id && x.raw === o.product_name) || lastLines.find(x => x.id === o.product_id && (x.size || '') === (o.size || '')) || {};
      return { base: o.product_name, labels: [], ...l, id: o.product_id ?? o.order_no, price: o.amount / o.qty, qty: o.qty, no: o.order_no };
    });
    $('#doneCap').hidden = !done.length;
    $('#doneTrack').hidden = false;
    $('#doneTrack a').hidden = !done.some(p => p.gb);  // 12/30 주문조회 = 공구·shop01만
    $('#doneCs').href = C.CS_URL;
    $('#doneInfo').innerHTML = `
      ${res.bundle_no ? `<p>묶음번호 <b>${esc(res.bundle_no)}</b></p>` : ''}
      ${done.length ? `<p class="note">접수일시 ${kstTxt(nowMs())}</p>` : ''}
      <ul class="list">${bigGroups(done)}</ul>
      ${sold.length ? `<p class="err">품절로 제외: ${sold.map(esc).join(', ')}</p>` : ''}
      ${missing > 0 ? `<p class="err">판매 종료된 상품 ${missing}개는 제외되었습니다.</p>` : ''}`;
    if (S01) {  // 12/31-5 입금 정보 먼저, 상품은 1줄씩
      const miss = [sold.length && `품절로 제외: ${sold.join(', ')}`, missing > 0 && `판매 종료된 상품 ${missing}개는 제외되었습니다.`].filter(Boolean);
      $('#s01Miss').textContent = miss.join(' / ');
      $('#s01Miss').hidden = !miss.length;
      $('#doneInfo').innerHTML = `<ul class="list">${s01Rows(done)}</ul>`;
      $('#doneCap').hidden = $('#doneTrack').hidden = true;
    }
    $('#bankName').textContent = `${C.BANK.name} · 예금주 ${C.BANK.holder}`;
    $('#bankAcc').textContent = C.BANK.account;
    $('#doneSum').textContent = won(res.total);
    $('#copySum').dataset.v = String(res.total);
    $('#doneDep').textContent = `입금자명: ${res.depositor}`;
    const quick = done.some(p => p.quick), sea = done.some(p => !p.quick);
    $('#doneShip').innerHTML = [quick && '바로배송: ' + SHIP_Q, sea && SHIP_O, quick && sea && '배송 방법이 달라 상품이 따로 도착합니다'].filter(Boolean).join('<br>');
    history = [];
    noteKey = '';
    const sd = $('#s-done');
    sd.querySelector('.thx')?.remove();
    if (!S01) sd.prepend(thanku());
    show('done', false);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const t = document.createElement('textarea');
      t.value = text;
      document.body.appendChild(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    }
    toast('복사되었습니다');
  }
  $('#copyAcc').onclick = () => copy(C.BANK.account.replace(/-/g, ''));
  $('#copySum').onclick = e => copy(e.target.dataset.v);

  // ─── 시작 ───
  if (S01) showCached();
  refresh();
  checkShop();
  api.onLiveChange(onLive);
  // 30초 반복 새로고침 대신: 화면을 다시 볼 때 1회 (휴대폰 잠금·다른 앱 다녀온 뒤 실시간 끊김 대비)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { refresh(); checkShop(); } });
})();
