# Stream Remux Cleaner

[English](../README.md) | [Korean](README.ko.md)

![Verify](https://img.shields.io/badge/verify-pass-brightgreen)
![Coverage](https://img.shields.io/badge/coverage-96.41%25-brightgreen)
![Coverage Threshold](https://img.shields.io/badge/threshold-S%2FL%2FF%2085%25%20%7C%20B%2070%25-blue)

## 개요

Stream Remux Cleaner는 확장자와 실제 컨테이너 형식이 다른 영상 파일을 remux 방식으로 정리하는 데스크톱 앱입니다.

대표적인 상황:

- 파일명은 `.mp4`
- 실제 형식은 `MPEG-TS`

이 프로그램은 재인코딩 없이 remux(`-c copy`)만 수행합니다.

## 플랫폼 지원

- 공식 지원: Windows 10/11 (x64)
- 배포 형식: portable `.exe`
- macOS/Linux는 공식 지원하지 않습니다.

## 주요 기능

- 로컬 파일 기반 데스크톱 작업 흐름
- 다중 파일 대기열 순차 처리
- 드래그 앤 드롭 + 파일 선택 버튼 지원
- 자동 진단 정보 표시
  - 확장자/실제 형식 불일치 여부
  - TS 계열 컨테이너 감지
  - 타임라인 시작 오프셋 경고
- 완료 요약 제공
  - 파일 형식 변경
  - 처리 전/후 크기
  - 줄어든 크기
  - 처리 시간
  - 출력 경로

## 지원 입력 형식

- `.mp4`
- `.ts`
- `.mts`

## 출력 방식

옵션 메뉴에서 아래 방식 중 선택할 수 있습니다.

- `*.fixed.mp4` 파일 생성
- 원본 파일 덮어쓰기

## 사용자 빠른 시작

1. 최신 릴리스 파일을 다운로드합니다.
2. `Stream Remux Cleaner.exe`를 실행합니다.
3. 파일을 끌어놓거나 `파일 추가` 버튼으로 대기열에 넣습니다.
4. `수정 시작` 버튼을 눌러 처리합니다.

## 신뢰/보안 안내

- 릴리스는 GitHub Actions에서 자동 빌드되어 GitHub Releases로 배포됩니다.
- 앱은 외부 네트워크 통신 없이 로컬에서만 파일을 분석/처리합니다.
- 변환은 remux(`-c copy`)만 수행하며, 오디오/비디오 재인코딩은 하지 않습니다.
- 원본 덮어쓰기 모드는 임시 파일 생성 후 교체하는 방식으로 실패 시 원본 손상 위험을 낮춥니다.
- FFmpeg/FFprobe 실행 파일은 저장소에 커밋하지 않으며, dist 준비 단계에서 다운로드한 아카이브를 SHA256으로 검증합니다.
- 릴리스 자산에는 다운로드 검증용 `.sha256` 파일을 함께 제공합니다.

Windows SHA256 검증 예시:

```powershell
certutil -hashfile "Stream Remux Cleaner.exe" SHA256
```

### FFmpeg 다운로드와 SHA256

- 이 프로젝트는 FFmpeg 바이너리를 저장소에 커밋하지 않습니다.
- dist 빌드에서 FFmpeg를 별도로 준비하며, `FFMPEG_WIN_ESSENTIALS_URL`과 `FFMPEG_WIN_ESSENTIALS_SHA256`를 모두 요구합니다.
- URL은 `.../builds/packages/ffmpeg-<버전>-essentials_build.zip`처럼 버전 고정 값을 사용하고, URL/SHA256은 항상 같이 갱신합니다.
- `FFMPEG_ALLOW_INSECURE_DOWNLOAD=1`은 검증을 생략하므로 권장하지 않습니다.

## 소스 빌드

요구 사항:

- Node.js 22.13 이상
- npm
- Windows 10/11 (x64)
- FFmpeg/FFprobe는 `dist` 시점에 프로젝트 스크립트로 다운로드/준비
- `FFMPEG_WIN_ESSENTIALS_URL` 환경변수로 버전 고정 FFmpeg 아카이브 URL 제공(가변 latest URL 사용 금지)
- `FFMPEG_WIN_ESSENTIALS_SHA256` 환경변수로 아카이브 SHA256 제공 (명시적 opt-out 없으면 필수)

명령:

```bash
npm install
npm run lint
npm run build
npm run dist
```

안전한 `dist` 빌드를 위해 `FFMPEG_WIN_ESSENTIALS_URL`과 `FFMPEG_WIN_ESSENTIALS_SHA256`를 환경변수로 설정하세요.

## 스크립트

- `npm run dev`: watch 빌드 + Electron 실행
- `npm run build`: 타입 검사 + 컴파일 + 렌더러 자산 복사
- `npm run dist`: 배포 패키지 생성
- `npm run audit:prod`: 런타임 의존성만 감사 (`--omit=dev`)
- `npm run audit:dist`: 패키징 산출물 점검
- `npm run lint`: 정적 분석
- `npm run test`: Vitest watch 모드
- `npm run test:run`: Vitest 1회 실행
- `npm run test:ci`: CI용 verbose 리포터로 테스트 실행
- `npm run test:coverage`: 커버리지/임계치 검증 포함 테스트 실행
- `npm run verify`: lint + typecheck + sync 체크 + 커버리지 게이트
- `npm run format`: Prettier 포맷

## 패키징 참고

- Windows 기본 배포 타깃은 portable exe입니다.
- 런타임 바이너리는 `resources/bin/win`에만 포함됩니다.
- `resources/bin/win/*.exe`는 저장소에 커밋하지 않으며 `npm run dist` 과정에서 준비합니다.
- dist 준비 단계에서 `FFMPEG_WIN_ESSENTIALS_URL`로 소스 URL을 고정하고, `FFMPEG_WIN_ESSENTIALS_SHA256`로 아카이브 무결성을 검증합니다.
- 임시 opt-out은 `FFMPEG_ALLOW_INSECURE_DOWNLOAD=1`로만 가능합니다(CI/릴리스에서는 비권장).
- 소스맵(`*.map`)은 배포 산출물에서 제외됩니다.

## 라이선스

- 앱 라이선스: GPL-3.0-only
- FFmpeg: GPL 조건으로 포함
- Electron/Chromium 고지: 배포물에 포함

라이선스 전문은 앱 도움말 메뉴와 `licenses/`에서 확인할 수 있습니다.
