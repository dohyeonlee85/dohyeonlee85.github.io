// 설정 (SUPABASE_URL 을 비워두면 데모 모드: 이 브라우저 안에서만 동작)
window.APP_CONFIG = {
  SUPABASE_URL: 'https://whoxllbbtghrgtdrlysl.supabase.co',
  // Project Settings > API Keys > Legacy anon public 키 (service_role 키 절대 금지)
  SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Indob3hsbGJidGdocmd0ZHJseXNsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMxMDAwMDMsImV4cCI6MjEwODY3NjAwM30.Ik97L_mM1O9EDjMkeKdNeBGIJuIPIocyPKt52O9aeIM',
  SHOP_NAME: '라이브 주문',
  // 12/28 공구 전용 주소. 이 주소로 열면 첫 화면 = 공구. 다른 이름으로 개설했으면 여기만 수정 (관리자 [링크 복사]도 이 주소)
  GB_NAME: 'Lucky Pick',
  GB_HOST: 'lucky-pick-658.pages.dev',
  S01_HOST: 'dohyeonlee85.github.io',  // 12/29 shop01 구매자 주소 (GitHub Pages)
  // 쇼핑몰 홍보: 관리자 화면에 상품 주소를 붙여넣으면 사이트 종류 자동 구분 (사이트별 등록 불필요)
  //  ○○.web.app / ○○.firebaseapp.com = Firebase 쇼핑몰 → 상품 첫 사진, 쇼핑몰 OFF면 그 사이트 상품만 숨김
  //  그 외 주소 = 상품 목록 파일(products.json) 쇼핑몰 → {사진주소}/{상품번호}/thumb.webp, 목록에서 지우면 숨김
  SHOP: {
    project: 'shop04-ab6c5',   // 예전에 등록한 홍보 상품(사이트 정보 없음)의 기본 쇼핑몰
    // 홍보 자동: 이 쇼핑몰들의 최근 등록 상품으로 하루 1회(05시 이후 첫 관리자 접속) 자동 채움 (직접 등록 = 고정)
    auto: ['shop03-8e79a', 'shop04-ab6c5', 'shop05-7a786'],
  },
  // 공구 신청 취소 요청 등 CS 채널 (카카오톡 채널 채팅)
  CS_URL: 'https://pf.kakao.com/_TcxlBX/chat',
  BANK:{ name: '하나은행', account: '652-910591-12007', holder: 'FANG LIANYU' },
};
