# WeChat Mini Program Setup

## What is included

- Backend APIs for mini program login/bind and invite alerts.
- Backend subscription message trigger when new invites are created.
- Mini program starter app under `miniprogram/`:
  - `pages/login`: bind WeChat + work account.
  - `pages/sponsor`: create consultations.
  - `pages/invitee`: receive alerts, popup reminders, and respond.

## Backend environment variables

Set these in Render service environment:

- `WECHAT_MINI_APP_ID`: mini program AppID.
- `WECHAT_MINI_APP_SECRET`: mini program AppSecret.
- `WECHAT_SUBSCRIBE_TEMPLATE_ID`: subscription template ID.
- `WECHAT_MINI_PAGE_PATH`: page path opened by message, default `pages/invitee/index`.

## Subscription popup behavior

1. Invitee opens mini program and binds account.
2. Invitee should subscribe to your message template in the mini program before leaving.
3. When sponsor creates invites, backend sends subscribe message to bound invitee openid.
4. Inside mini program, `pages/invitee` polls `/api/invitee/alerts` every 15 seconds.
5. New items trigger a `wx.showModal` popup in-app.

## New backend APIs

- `POST /api/wx/login` body: `{ code }`
- `POST /api/wx/bind` body: `{ code?, openid?, workId, password, templateId? }`
- `POST /api/wx/template` body: `{ openid, templateId }`
- `GET /api/invitee/alerts?workId=...`

## Important notes

- WeChat subscription message only works when user has accepted the template permission.
- Template keyword fields must match the template configured in WeChat. Current payload uses `thing1/thing2/thing3/time4`.
- If your template keywords differ, adjust `getInviteAlertPayload` in `server.js`.
