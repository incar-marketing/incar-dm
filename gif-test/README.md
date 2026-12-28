# 움짤(GIF) DM 테스트

- 주소: https://incar-marketing.github.io/incar-dm/gif-test/ (사이트 어디에도 링크 없음, 검색 노출 막음)
- 기존 사이트·관리자·templates/ 는 건드리지 않음. 이 폴더만 지우면 테스트가 끝남.
- 구조: index.html(본 사이트 복사, `<base href="../">`로 공용 css·글꼴·로고 사용, 구글 태그 매니저 뺌) + js/(assets/js 복사본) + templates/(테스트 DM 1개)
- 바뀐 곳: js/templates.js(템플릿 경로), js/renderer.js(renderGifBlob), js/download.js(배경에 animation 이 있으면 사진 저장 → GIF)
- 움짤 배경: template.json backgrounds[].animation = { frames: [그림 파일들], delays: [ms] }. 미리보기는 file(마지막 장면)을 씀
- GIF 만들기: js/gifenc.esm.js (gifenc 1.0.3, MIT © Matt DesLauriers)
