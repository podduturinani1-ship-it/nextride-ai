import L from 'leaflet'

export function createCurrentLocationIcon() {
  return L.divIcon({
    className: 'nr-marker-pin',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:44px;height:44px;">
        <span style="position:absolute;width:42px;height:42px;border-radius:9999px;background:rgba(59,130,246,0.24);border:1px solid rgba(59,130,246,0.4);"></span>
        <span style="position:relative;width:16px;height:16px;border-radius:9999px;background:#3B82F6;border:3px solid #FFFFFF;box-shadow:0 2px 10px rgba(0,0,0,0.55);"></span>
      </div>
    `,
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    popupAnchor: [0, -16],
  })
}

export function createPickupIcon() {
  return L.divIcon({
    className: 'nr-marker-pin',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:30px;height:30px;">
        <span style="position:absolute;width:26px;height:26px;border-radius:9999px;background:rgba(57,185,120,0.26);"></span>
        <span style="position:relative;width:15px;height:15px;border-radius:9999px;background:#39B978;border:3px solid #FFFFFF;box-shadow:0 2px 10px rgba(0,0,0,0.65);"></span>
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15],
  })
}

export function createDestinationIcon() {
  return L.divIcon({
    className: 'nr-marker-pin',
    html: `
      <div style="position:relative;display:flex;align-items:center;justify-content:center;width:30px;height:30px;">
        <span style="position:absolute;width:24px;height:24px;border-radius:6px;background:rgba(224,82,82,0.24);"></span>
        <span style="position:relative;width:15px;height:15px;border-radius:3px;background:#E05252;border:3px solid #FFFFFF;box-shadow:0 2px 10px rgba(0,0,0,0.65);"></span>
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15],
  })
}

export function createDriverIcon() {
  return L.divIcon({
    className: 'nr-marker-pin',
    html: `
      <div style="display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9999px;background:#FFFFFF;border:3px solid #121212;box-shadow:0 4px 16px rgba(0,0,0,0.7);">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#121212" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
          <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/>
          <circle cx="7" cy="17" r="2"/>
          <path d="M9 17h6"/>
          <circle cx="17" cy="17" r="2"/>
        </svg>
      </div>
    `,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    popupAnchor: [0, -19],
  })
}

export function createStationIcon(color = '#EF4444') {
  return L.divIcon({
    className: 'nr-marker-pin',
    html: `
      <div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:8px;background:${color};border:2.5px solid #F5F5F5;box-shadow:0 3px 12px rgba(0,0,0,0.55);color:#FFFFFF;font-weight:800;font-size:12px;font-family:Inter,sans-serif;">
        M
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  })
}

export function createHubIcon() {
  return L.divIcon({
    className: 'nr-marker-pin',
    html: `
      <div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#E5A93B;border:2.5px solid #121212;box-shadow:0 3px 12px rgba(0,0,0,0.55);color:#121212;font-weight:800;font-size:12px;font-family:Inter,sans-serif;">
        T
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15],
  })
}

export function createNearbyVehicleIcon(vehicleType: string) {
  const svg =
    vehicleType === 'bike'
      ? '<circle cx="6.5" cy="16.5" r="2.5"/><circle cx="17.5" cy="16.5" r="2.5"/><path d="M6.5 16.5L10 10h4l3.5 6.5"/><path d="M10 10l-1-3h3"/>'
      : vehicleType === 'auto'
        ? '<path d="M5 17h14v-5l-3-5H8L5 12v5z"/><circle cx="8" cy="17" r="1.8"/><circle cx="16" cy="17" r="1.8"/>'
        : '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>'
  const accent = vehicleType === 'premium' ? '#E5A93B' : '#4cc38a'

  return L.divIcon({
    className: 'nr-marker-pin',
    html: `
      <div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#19191b;border:2px solid ${accent};box-shadow:0 3px 10px rgba(0,0,0,0.6);">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ededed" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          ${svg}
        </svg>
      </div>
    `,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
    popupAnchor: [0, -15],
  })
}
