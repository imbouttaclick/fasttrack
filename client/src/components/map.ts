import L from "leaflet";

export interface RouteMapOptions {
  containerId: string;
  center?: [number, number];
  zoom?: number;
  onMapClick?: (lat: number, lng: number) => void;
}

function makePinIcon(label: string, cls: string): L.DivIcon {
  return L.divIcon({
    className: "",
    html: `<div class="ft-pin-badge ${cls}">${label}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -18],
  });
}

export class DeliveryMap {
  private map: L.Map;
  private layerGroup: L.LayerGroup;

  constructor(opts: RouteMapOptions) {
    this.map = L.map(opts.containerId, {
      center: opts.center || [58.6005, 49.654],
      zoom: opts.zoom || 12,
      attributionControl: true,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 19,
    }).addTo(this.map);

    this.layerGroup = L.layerGroup().addTo(this.map);

    if (opts.onMapClick) {
      this.map.on("click", (e: L.LeafletMouseEvent) => {
        opts.onMapClick?.(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6))
        );
      });
    }

    // Небольшой reflow после монтирования в DOM
    setTimeout(() => this.map.invalidateSize(), 150);
  }

  renderRoute(params: {
    pickup?: [number, number] | null;
    pickupLabel?: string;
    delivery?: [number, number] | null;
    deliveryLabel?: string;
    geometry?: [number, number][];
    courier?: [number, number] | null;
    courierLabel?: string;
  }): void {
    this.layerGroup.clearLayers();
    const bounds: L.LatLngExpression[] = [];

    if (params.geometry && params.geometry.length >= 2) {
      L.polyline(params.geometry, {
        color: "#2563eb",
        weight: 5,
        opacity: 0.85,
      }).addTo(this.layerGroup);
      for (const pt of params.geometry) {
        bounds.push(pt);
      }
    }

    if (params.pickup) {
      L.marker(params.pickup, { icon: makePinIcon("А", "ft-pin-a") })
        .bindPopup(`<b>Откуда:</b> ${params.pickupLabel || "Точка А"}`)
        .addTo(this.layerGroup);
      bounds.push(params.pickup);
    }

    if (params.delivery) {
      L.marker(params.delivery, { icon: makePinIcon("Б", "ft-pin-b") })
        .bindPopup(`<b>Куда:</b> ${params.deliveryLabel || "Точка Б"}`)
        .addTo(this.layerGroup);
      bounds.push(params.delivery);
    }

    if (params.courier) {
      L.marker(params.courier, { icon: makePinIcon('<i class="bi bi-truck"></i>', "ft-pin-courier") })
        .bindPopup(`<b>Курьер:</b> ${params.courierLabel || "На маршруте"}`)
        .addTo(this.layerGroup);
      bounds.push(params.courier);
    }

    if (bounds.length >= 2) {
      this.map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 15 });
    } else if (bounds.length === 1) {
      this.map.setView(bounds[0], 14);
    }
  }

  destroy(): void {
    this.map.remove();
  }
}
