# FocusShield — Tab Focus Tracking Blocker

## Cách cài đặt

1. Mở Edge/Chrome, truy cập: `edge://extensions` hoặc `chrome://extensions`
2. Bật **Chế độ nhà phát triển** (Developer mode) ở góc trên phải
3. Nhấn **Tải tiện ích đã giải nén** (Load unpacked)
4. Chọn thư mục `focus-shield-extension`
5. Extension đã hoạt động!

## Các tính năng bảo vệ

| API bị chặn | Mô tả |
|-------------|-------|
| `document.visibilityState` | Luôn trả về `"visible"` |
| `document.hidden` | Luôn trả về `false` |
| `document.hasFocus()` | Luôn trả về `true` |
| `visibilitychange` event | Bị nuốt, không kích hoạt |
| `blur` / `focus` events (window) | Bị chặn |
| `pagehide` / `pageshow` events | Bị chặn |
| `sendBeacon()` | Lọc tracking beacons |
| Webkit/Moz/MS prefixes | Tất cả đều bị chặn |

## Cách hoạt động

Extension inject một script vào **page context** (WORLD: MAIN) tại `document_start`,
trước khi bất kỳ code nào của trang web chạy. Script này override các Web API
bằng cách dùng `Object.defineProperty` và proxy EventTarget để chặn hoàn toàn.
