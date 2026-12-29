// 데이터 접근 계층 (Supabase)
(function () {
  const C = window.APP_CONFIG;
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
  const unwrap = ({ data, error }) => {
    if (error) throw new Error(error.message);
    return data;
  };
  const normPhone = p => {
    const d = String(p || '').replace(/\D/g, '');
    return d.length === 10 && d[0] === '1' ? '0' + d : d;
  };
  const watch = (name, tables, cb, onStatus) => {
    const ch = sb.channel(name);
    tables.forEach(table => ch.on('postgres_changes', { event: '*', schema: 'public', table }, payload => cb(payload)));
    ch.subscribe(st => onStatus && onStatus(st));
  };
  // 12/16 외부 요청 8초 제한 (응답 없으면 실패 처리)
  const fetchT = (url, opt = {}) => {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), 8000);
    return fetch(url, { ...opt, signal: c.signal }).catch(e => { throw new Error(e.name === 'AbortError' ? '쇼핑몰 응답 지연' : e.message); }).finally(() => clearTimeout(t));
  };
  const ADMIN_COLS = 'id,name,price,kind,stock,sizes,colors,image_url,thumb_url,detail_urls,ptype,end_at,shown_at,hidden,active,list_price,start_at,gb_no,label_urls,no_combo';
  const S01_COLS = ADMIN_COLS + ',s01_tab,s01_wait';  // 12/29 shop01 탭·공개 대기 (SQL 실행 후 사용)  // 12/19 기존가·시작일·공구 묶음(수정 창 값 유지)

  window.api = {
    normPhone,
    // ─── 구매자 ───
    async liveState(s01) {
      if (s01) {  // 12/29 shop01 상품만 조회 (shop01_state_1229.sql). 함수가 없으면 아래 기존 방식
        const pre = window.S01_PRE;  // 화면 파일을 받는 동안 미리 요청해 둔 결과 (첫 1번만)
        window.S01_PRE = null;
        const d = pre && await pre;
        if (d) return d;
        const r = await sb.rpc('s01_state');
        if (!r.error && r.data) return r.data;
      }
      return unwrap(await sb.rpc('live_state'));
    },
    // 바뀐 행만 전달 (payload.table·eventType·new·old) → 구매자 화면은 전체 다시 받지 않음
    onLiveChange(cb) {
      watch('live', ['products', 'settings'], cb);
    },
    async lookupBuyer(name, phone) {
      return unwrap(await sb.rpc('lookup_buyer', { p_name: name, p_phone: phone }));
    },
    async submitOrder(p) {
      return unwrap(await sb.rpc('submit_order', p));
    },
    // ─── 쇼핑몰 홍보 ───
    // 상품 주소 → { src: 'fb:프로젝트' | 'gh:사이트주소/', id: 상품번호 }  (주소 형식 …/#/p/번호, …/#/번호)
    parseShopUrl(text) {
      let u;
      try { u = new URL(String(text || '').trim()); } catch (e) { return null; }
      const m = u.hash.match(/^#\/(?:p\/)?([^?&#\s/]+)/);
      if (!m || m[1] === 'cart') return null;
      const id = decodeURIComponent(m[1]);
      const fb = u.hostname.match(/^([a-z0-9-]+)\.(?:web\.app|firebaseapp\.com)$/i);
      const src = fb ? 'fb:' + fb[1].toLowerCase() : 'gh:' + u.origin + u.pathname.replace(/[^/]*$/, '');
      return { src, id };
    },
    // 홍보 항목의 사이트·상품번호 (예전 항목 = 기본 쇼핑몰)
    promoSrc: x => x.src || 'fb:' + C.SHOP.project,
    promoId: x => x.id || x.pid,
    // 화면 표시용 사이트 이름 (shop04-ab6c5, lok777 …)
    siteLabel(src) {
      if (src.startsWith('fb:')) return src.slice(3);
      const u = new URL(src.slice(3));
      return (u.hostname.split('.')[0] + u.pathname).replace(/\/+$/, '').replace(/\//g, '-');
    },
    // Firebase 쇼핑몰 문서 1개 읽기 (로그인·키 불필요, 쇼핑몰 화면과 같은 공개 데이터)
    async fbDoc(project, path) {
      const r = await fetchT(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/${path}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('쇼핑몰 응답 ' + r.status);
      return (await r.json()).fields || {};
    },
    // 상품 목록 파일 쇼핑몰: { base: 사진 주소, items: [{id, v}] }
    async ghList(site) {
      const r = await fetchT(site + 'products.json', { cache: 'no-cache' });
      if (!r.ok) throw new Error('쇼핑몰 응답 ' + r.status);
      const d = await r.json();
      return { base: String(d.base || '').replace(/\/$/, ''), items: Array.isArray(d.items) ? d.items : [] };
    },
    // 상품 1개 → { img, hidden }  (관리자 등록·다시 불러오기)
    async shopItem(src, id) {
      if (src.startsWith('fb:')) {
        const f = await this.fbDoc(src.slice(3), 'products/' + encodeURIComponent(id));
        if (!f) throw new Error('쇼핑몰에 없는 상품입니다');
        const img = f.T && f.T.arrayValue && (f.T.arrayValue.values || [])[0];
        if (!img || !img.stringValue) throw new Error('타이틀 사진이 없는 상품입니다');
        return { img: img.stringValue, hidden: f.visible && f.visible.booleanValue === false };
      }
      const { base, items } = await this.ghList(src.slice(3));
      const p = items.find(x => String(x.id) === String(id));
      if (!p) throw new Error('쇼핑몰에 없는 상품입니다');
      return { img: `${base}/${encodeURIComponent(id)}/thumb.webp${p.v ? '?v=' + p.v : ''}`, hidden: false };
    },
    // 쇼핑몰 상품 사진 전체 → 상품 사진 칸 (첫 장 = 대표, 2~9번째 = 세부 8장). 쇼핑몰 주소 그대로 사용 (재업로드 없음)
    async shopPhotos(src, id) {
      let list, info = {};  // 12/18 공구: 이름·사이즈·쇼핑몰가도 함께 (Firebase 쇼핑몰만)
      if (src.startsWith('fb:')) {
        const f = await this.fbDoc(src.slice(3), 'products/' + encodeURIComponent(id));
        if (!f) throw new Error('쇼핑몰에 없는 상품입니다');
        const arr = k => ((f[k] && f[k].arrayValue && f[k].arrayValue.values) || []).map(x => x.stringValue).filter(Boolean);
        const str = k => (f[k] && (f[k].stringValue ?? f[k].integerValue ?? f[k].doubleValue)) || '';
        list = [...arr('T'), ...arr('D')];  // 12/18 타이틀 + 상세 사진 모두
        info = { name: String(str('name')).trim(), size: String(str('size')).trim(), shop_price: Number(str('price')) || 0 };
      } else {
        list = [(await this.shopItem(src, id)).img];
      }
      if (!list.length) throw new Error('사진이 없는 상품입니다');
      const det = list.slice(1, 41);  // 12/19 쇼핑몰 사진 전체 (대표 1 + 세부 40장까지)
      return { image_url: list[0], thumb_url: list[0], detail_urls: det.length ? det : null, total: list.length, ...info };
    },
    // 구매자 화면 확인: Firebase = ON/OFF (문서 없음 = ON), 목록 파일 = 상품번호→사진 버전 Map
    async siteCheck(src) {
      if (src.startsWith('fb:')) {
        const f = await this.fbDoc(src.slice(3), 'site/status');
        return !(f && f.open && f.open.booleanValue === false);
      }
      const { items } = await this.ghList(src.slice(3));
      return new Map(items.map(x => [String(x.id), x.v ? String(x.v) : '']));
    },
    // Firebase 쇼핑몰 최근 등록 상품 n개 (등록일 순, 읽기 = 받은 상품 수만큼) → [{id, img}] 숨김·사진 없음 제외
    async shopLatest(project, n) {
      const r = await fetchT(`https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents:runQuery`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'products' }], orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }], limit: n } }),
      });
      if (!r.ok) throw new Error('쇼핑몰 응답 ' + r.status);
      return (await r.json()).filter(x => x.document).map(({ document: d }) => {
        const f = d.fields || {};
        const img = f.T && f.T.arrayValue && ((f.T.arrayValue.values || [])[0] || {}).stringValue;
        const c = f.createdAt || {};
        const t = c.timestampValue ? Date.parse(c.timestampValue) : Number(c.integerValue || c.doubleValue || 0);  // 등록 시각(사이트 합산 정렬용)
        return { id: d.name.split('/').pop(), img, t: t || 0, hidden: f.visible && f.visible.booleanValue === false };
      }).filter(x => x.img && !x.hidden);
    },
    promoClick(pid) {
      sb.rpc('promo_click', { p_pid: pid }).then(() => {}, () => {});  // 실패해도 이동은 진행
    },
    // ─── 관리자 ───
    async session() {
      return (await sb.auth.getSession()).data.session;
    },
    async signIn(email, password) {
      unwrap(await sb.auth.signInWithPassword({ email, password }));
    },
    async signOut() {
      await sb.auth.signOut();
    },
    // 관리자 목록: 최근 7일 노출 상품 + 종료일이 7일 안 상품 + 전시 상품 전체 (12/16 필요한 열만, n건씩 · 더보기)
    async adminProducts(n = 60) {
      const since = new Date(Date.now() - 7 * 864e5).toISOString();
      return unwrap(await sb.from('products').select(ADMIN_COLS).eq('active', true).neq('gb_no', 4)  // 12/29 shop01 상품 = shop01-admin.html에서 관리
        .or(`shown_at.gte.${since},end_at.gte.${since},ptype.eq.전시`).order('id', { ascending: false }).limit(n));
    },
    // 12/16 수량 −/+ : 서버에서 증감 → 바뀐 수량
    async stockAdd(id, delta) {
      return unwrap(await sb.rpc('product_stock_add', { p_id: id, p_delta: delta }));
    },
    // ─── 12/29 shop01 관리자 (shop01-admin.html). 상품 = 공구 묶음 4, 주문·입금은 공구와 공유 ───
    async s01Products() {
      return unwrap(await sb.from('products').select(S01_COLS).eq('active', true).eq('ptype', '공구').eq('gb_no', 4).order('shown_at', { ascending: false }).limit(1000));
    },
    // 종료일 2099년 = 계속 판매 + 시트의 '7일 지난 사진 자동 삭제' 대상에서 제외
    async s01Add(row) {
      unwrap(await sb.from('products').insert({ ...row, kind: '새상품', ptype: '공구', gb_no: 4, end_at: '2099-12-31T14:59:00Z' }));
    },
    // 구매자 탭 [{id, name}] = settings.show_tabs.s01_tabs. 저장 직전 최신 값을 다시 읽어 다른 설정은 그대로 유지
    async s01Tabs() {
      return (unwrap(await sb.from('settings').select('show_tabs').eq('id', 1).single()).show_tabs || {}).s01_tabs || [];
    },
    async s01SaveTabs(tabs) {
      const cur = unwrap(await sb.from('settings').select('show_tabs').eq('id', 1).single()).show_tabs || {};
      await this.setShowTabs({ ...cur, s01_tabs: tabs });
    },
    async s01Orders() {
      return unwrap(await sb.from('orders').select('*').like('product_name', '[shop01]%').order('id', { ascending: false }).limit(200));
    },
    async uploadImage(file, suffix = '') {
      const path = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + suffix + (file.type === 'image/webp' ? '.webp' : '.jpg');
      unwrap(await sb.storage.from('products').upload(path, file, { contentType: file.type }));
      return sb.storage.from('products').getPublicUrl(path).data.publicUrl;
    },
    // 사진 묶음 업로드: photo 대표(1200px) + thumb 목록용(400px) + details 세부(1200px, 최대 8장)
    // 12/16 중간에 실패하면 이미 올린 파일 삭제 후 오류
    async uploadPhotos({ photo, thumb, details, labels }) {
      const out = {};
      try {
        if (photo) out.image_url = await this.uploadImage(photo);
        if (thumb) out.thumb_url = await this.uploadImage(thumb, '-t');
        if (details && details.length) out.detail_urls = await Promise.all(details.map(f => this.uploadImage(f, '-d')));  // 동시 업로드, 순서 유지
        if (labels && labels.length) out.label_urls = await Promise.all(labels.map(f => this.uploadImage(f, '-c')));  // 12/27 컬러 번호 라벨 사진
      } catch (e) {
        await this.removePhotos([out.image_url, out.thumb_url, ...(out.detail_urls || [])]);
        throw e;
      }
      return out;
    },
    // 12/16 DB 저장 실패 시 방금 올린 사진 삭제
    async addProduct({ name, price, kind, stock, sizes, colors, photo, thumb, details, ptype, end_at, remote, list_price, start_at, gb_no, labels, no_combo }) {
      // 12/18 쇼핑몰 불러오기 결과엔 상품명·사이즈 등도 있음 → 사진 칸만 저장
      const urls = remote ? { image_url: remote.image_url, thumb_url: remote.thumb_url, detail_urls: remote.detail_urls, ...await this.uploadPhotos({ labels }) } : await this.uploadPhotos({ photo, thumb, details, labels });
      if (urls.detail_urls && !urls.detail_urls.length) urls.detail_urls = null;
      try {
        unwrap(await sb.from('products').insert({ name, price, kind, stock, sizes, colors, ptype, end_at, ...urls, ...(ptype === '공구' ? { list_price: list_price || null, start_at: start_at || null, gb_no: gb_no || 1, no_combo: no_combo || null } : {}) }));
      } catch (e) {
        await this.removePhotos([...(remote ? [] : [urls.image_url, urls.thumb_url, ...(urls.detail_urls || [])]), ...(urls.label_urls || [])]);
        throw e;
      }
    },
    // 공개 주소 → 저장소 파일 삭제 (사진 교체·세부 사진 삭제 시). 실패해도 상품 저장은 진행
    async removePhotos(urls) {
      const paths = (urls || []).map(u => {
        const m = String(u || '').match(/\/object\/public\/products\/([^?#]+)/);
        return m ? decodeURIComponent(m[1]) : null;
      }).filter(Boolean);
      if (!paths.length) return true;
      try { await sb.storage.from('products').remove(paths); } catch (e) { console.warn('사진 삭제 실패', e); return false; }
      return true;
    },
    // 12/27 이 상품의 주문 건수 (컬러 번호·라벨 사진 수정 경고용)
    async orderCount(id) {
      const { count, error } = await sb.from('orders').select('id', { count: 'exact', head: true }).eq('product_id', id);
      if (error) throw new Error(error.message);
      return count || 0;
    },
    async updateProduct(id, patch) {
      unwrap(await sb.from('products').update(patch).eq('id', id));
    },
    // 쇼핑몰 공구신청 목록: 인원 많은 순 (12/07 이미 공구로 연 건은 제외)
    async waitList() {
      return unwrap(await sb.from('gb_wait').select('id,shop_src,shop_id,url,thumb,name,cnt,updated_at')
        .is('opened_at', null)
        .order('cnt', { ascending: false }).order('updated_at', { ascending: false }).limit(100));
    },
    async waitDelete(id) {
      unwrap(await sb.from('gb_wait').delete().eq('id', id));
    },
    // 12/07 공구로 열었음 표시: 목록에서 빠지고, 구매자 재방문 배너가 이 값을 읽음
    async waitOpen(id) {
      unwrap(await sb.rpc('gb_wait_open', { p_id: id }));
    },
    // 12/07 정리: 3명 미만 7일 경과 삭제 + 오픈 후 14일 경과 삭제
    async waitSweep() {
      return unwrap(await sb.rpc('gb_wait_sweep'));
    },
    // 12/21 공구 목표 개수: 현황·입금 요청 명단 (부르면 마감·불발·미입금 정리 먼저) / 목표 저장 (null = 바로 입금)
    async gbAdmin() {
      return unwrap(await sb.rpc('gb_admin')) || [];
    },
    async gbSetTarget(n, target) {
      unwrap(await sb.rpc('gb_set_target', { p_no: n, p_target: target }));
    },
    async saveTexts(hint, closed_text, notice) {
      unwrap(await sb.from('settings').update({ hint, closed_text, notice }).eq('id', 1));
    },
    async adminPromo() {
      const [s, c] = await Promise.all([
        sb.from('settings').select('promo').eq('id', 1).single(),
        sb.from('promo_clicks').select('pid, n'),
      ]);
      return { promo: unwrap(s).promo || [], clicks: Object.fromEntries((unwrap(c) || []).map(r => [r.pid, r.n])) };
    },
    async savePromo(promo) {
      unwrap(await sb.from('settings').update({ promo }).eq('id', 1));
    },
    // 12/28 럭키픽 탭: 오늘 공구 주문·입금대기 건수 (상품 줄 기준, 입금대기 = 최근 30일)
    async gbStats() {
      const day = new Date(Math.floor((Date.now() + 9 * 36e5) / 864e5) * 864e5 - 9 * 36e5).toISOString();  // 한국 0시
      const q = since => sb.from('orders').select('id', { count: 'exact', head: true }).like('order_no', '%-G%').not('product_name', 'like', '[shop01]%').gte('created_at', since);
      const [a, b] = await Promise.all([q(day).not('deposit_status', 'like', '%취소%'), q(new Date(Date.now() - 30 * 864e5).toISOString()).eq('deposit_status', '입금대기')]);
      if (a.error || b.error) throw new Error((a.error || b.error).message);
      return { today: a.count || 0, wait: b.count || 0 };
    },
    async setShowTabs(show_tabs) {
      unwrap(await sb.from('settings').update({ show_tabs }).eq('id', 1));
    },
    async setAccepting(on) {
      unwrap(await sb.from('settings').update({ accepting: on }).eq('id', 1));
    },
    // 일마감 묶음 목록 (같은 마감 = 같은 closed_at)
    // 마감 후 7일 지난 묶음은 목록에서 제외 (구글시트 마감로그는 그대로 보관)
    async closedBatches() {
      const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const rows = unwrap(await sb.from('orders').select('closed_at').not('closed_at', 'is', null).gte('closed_at', since)
        .order('closed_at', { ascending: false }).limit(3000));
      const map = new Map();
      rows.forEach(r => map.set(r.closed_at, (map.get(r.closed_at) || 0) + 1));
      return [...map].map(([at, count]) => ({ at, count }));
    },
    async closedOrders(at) {
      return unwrap(await sb.from('orders').select('*, products(image_url, label_urls)').eq('closed_at', at).order('id'));
    },
    // 12/25 포장 카드 건수 대조용: 마감 묶음들의 DB 주문 건수
    async closedCount(ats) {
      const { count, error } = await sb.from('orders').select('id', { count: 'exact', head: true }).in('closed_at', ats);
      if (error) throw error;
      return count;
    },
    // 12/16 바뀐 행 전달 + 연결 상태(재연결 시 전체 다시 받기용)
    onAdminChange(cb, onStatus) {
      watch('admin', ['products', 'settings'], cb, onStatus);
    },
  };
})();
