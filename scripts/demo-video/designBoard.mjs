// The page behind the web links in the spec's References table, for the README screenshots and the
// demo video: a made-up design board on a reserved example.com address, served locally so the
// capture never leaves the machine.
export const DESIGN_BOARD = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { margin: 0; font: 14px/1.4 Inter, system-ui, sans-serif; background: #eef2f7; color: #0f172a; }
  header { display: flex; align-items: center; gap: 12px; padding: 14px 22px; background: #fff; border-bottom: 1px solid #e2e8f0; }
  header b { font-size: 16px; } header span { color: #64748b; }
  .tag { margin-left: auto; background: #dcfce7; color: #166534; border-radius: 999px; padding: 3px 10px; font-weight: 600; font-size: 12px; }
  main { display: flex; gap: 28px; padding: 28px 22px; }
  .frame { width: 190px; } .frame p { margin: 0 0 8px; color: #64748b; font-size: 12px; }
  .phone { height: 330px; border-radius: 24px; background: #0f172a; padding: 8px; }
  .screen { height: 100%; border-radius: 18px; background: #fff; padding: 22px 16px; box-sizing: border-box; }
  h3 { margin: 18px 0 4px; font-size: 16px; } small { color: #64748b; font-size: 11px; }
  .field { margin-top: 16px; height: 30px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f1f5f9; }
  .btn { margin-top: 10px; height: 30px; border-radius: 8px; background: #2563eb; color: #fff; display: grid; place-items: center; font-weight: 600; font-size: 12px; }
  .warn { margin-top: 16px; padding: 10px; border-radius: 8px; background: #fef3c7; color: #92400e; font-size: 12px; }
</style></head><body>
<header><b>Mobile app / Login</b><span>Design board · version 3</span><span class="tag">Approved by Design</span></header>
<main>
  <div class="frame"><p>1. Create account</p><div class="phone"><div class="screen"><h3>Create account</h3><small>Email or Google</small><div class="field"></div><div class="btn">Continue</div></div></div></div>
  <div class="frame"><p>2. Enter code</p><div class="phone"><div class="screen"><h3>Enter your code</h3><small>6 digits sent by email</small><div class="field"></div><div class="btn">Verify</div></div></div></div>
  <div class="frame"><p>3. Locked out</p><div class="phone"><div class="screen"><h3>Try again later</h3><small>Too many attempts</small><div class="warn">Locked for 30 minutes. Contact support if you need help.</div></div></div></div>
</main></body></html>`;
