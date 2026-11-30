const SKY_TINTS = {
  morning: 'rgba(254, 249, 195, 0.14)',
  afternoon: 'rgba(255, 255, 255, 0)',
  golden_hour: 'rgba(251, 146, 60, 0.18)',
  evening: 'rgba(30, 41, 59, 0.24)',
};
export function renderWorld(ctx, state, tileSize = 36) {
  const { width: cw, height: ch } = ctx.canvas;
  ctx.clearRect(0, 0, cw, ch);
  if (!state.world) return;
  const palette = state.world.palette || { wall: '#1d4ed8', roof: '#1e3a8a', accent: '#60a5fa', ground: '#e2e8f0' };
  if (state.mode === 'overworld') {
    const { width, height } = state.world.grid;
    const mapW = width * tileSize;
    const mapH = height * tileSize;
    // Paved cobblestone base
    ctx.fillStyle = palette.ground || '#e2e8f0';
    ctx.fillRect(0, 0, mapW, mapH);
    // Subtle sidewalk grid lines
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.07)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= width; x++) {
      ctx.beginPath();
      ctx.moveTo(x * tileSize, 0);
      ctx.lineTo(x * tileSize, mapH);
      ctx.stroke();
    }
    for (let y = 0; y <= height; y++) {
      ctx.beginPath();
      ctx.moveTo(0, y * tileSize);
      ctx.lineTo(mapW, y * tileSize);
      ctx.stroke();
    }
    // Draw 2.5D venues
    for (const v of state.world.venues) {
      const bx = v.x * tileSize;
      const by = v.y * tileSize;
      const bw = v.w * tileSize;
      const bh = v.h * tileSize;
      // Ground drop shadow
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.fillRect(bx + 6, by + 6, bw, bh);
      // Building facade
      ctx.fillStyle = palette.wall;
      ctx.fillRect(bx, by, bw, bh);
      // Pitched 2.5D roof overhang
      ctx.fillStyle = palette.roof;
      ctx.fillRect(bx - 2, by - 4, bw + 4, Math.floor(bh * 0.42));
      // Windows
      ctx.fillStyle = state.world.timeOfDay === 'evening' ? '#fef08a' : '#f8fafc';
      const winCount = Math.max(2, v.w - 1);
      for (let i = 0; i < winCount; i++) {
        const wx = bx + 12 + i * Math.floor((bw - 24) / winCount);
        const wy = by + Math.floor(bh * 0.52);
        ctx.fillRect(wx, wy, 14, 16);
      }
      // Signboard banner
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.fillRect(bx + 4, by + 4, bw - 8, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillText(v.name.slice(0, 18), bx + 8, by + 16);
      // Doorway mat (green glow)
      const dx = v.doorExit.x * tileSize;
      const dy = v.doorExit.y * tileSize;
      const collected = state.collected?.has(v.id);
      ctx.fillStyle = collected ? '#10b981' : '#22c55e';
      ctx.fillRect(dx + 5, dy + 5, tileSize - 10, tileSize - 10);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.strokeRect(dx + 5, dy + 5, tileSize - 10, tileSize - 10);
    }
    // Time-of-day atmospheric tint
    const tint = SKY_TINTS[state.world.timeOfDay] || SKY_TINTS.afternoon;
    ctx.fillStyle = tint;
    ctx.fillRect(0, 0, mapW, mapH);
  } else {
    // 2.5D Landmark Interior Room
    const intr = state.activeVenue.interior;
    const offsetX = Math.floor((cw - intr.width * tileSize) / 2);
    const offsetY = Math.floor((ch - intr.height * tileSize) / 2);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(0, 0, cw, ch);
    // Warm timber floor
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(offsetX, offsetY, intr.width * tileSize, intr.height * tileSize);
    ctx.strokeStyle = '#92400e';
    ctx.lineWidth = 4;
    ctx.strokeRect(offsetX, offsetY, intr.width * tileSize, intr.height * tileSize);
    // Woven center rug
    ctx.fillStyle = 'rgba(217, 119, 6, 0.14)';
    ctx.fillRect(offsetX + tileSize, offsetY + tileSize, (intr.width - 2) * tileSize, (intr.height - 2) * tileSize);
    // Obstacles / tables
    for (const o of intr.obstacles || []) {
      ctx.fillStyle = '#b45309';
      ctx.fillRect(offsetX + o.x * tileSize + 5, offsetY + o.y * tileSize + 5, tileSize - 10, tileSize - 10);
    }
    // Exit door mat
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(offsetX + intr.entrance.x * tileSize + 4, offsetY + intr.entrance.y * tileSize + 4, tileSize - 8, tileSize - 8);
    // Host character
    ctx.fillStyle = '#0284c7';
    ctx.beginPath();
    ctx.arc(offsetX + intr.host.x * tileSize + tileSize / 2, offsetY + intr.host.y * tileSize + tileSize / 2, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillText(intr.host.name || 'Host', offsetX + intr.host.x * tileSize - 4, offsetY + intr.host.y * tileSize - 2);
    // Keepsake token (if not yet collected)
    if (!state.collected?.has(state.activeVenue.id)) {
      const kx = offsetX + intr.keepsake.x * tileSize + tileSize / 2;
      const ky = offsetY + intr.keepsake.y * tileSize + tileSize / 2;
      ctx.fillStyle = '#f59e0b';
      ctx.beginPath();
      ctx.arc(kx, ky, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    // Player in interior coordinates
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.arc(offsetX + state.player.x * tileSize + tileSize / 2, offsetY + state.player.y * tileSize + tileSize / 2, 10, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // Player in overworld coordinates
  const px = state.player.x * tileSize + tileSize / 2;
  const py = state.player.y * tileSize + tileSize / 2;
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.arc(px, py, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();
}