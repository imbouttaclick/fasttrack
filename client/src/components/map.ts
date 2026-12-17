import Feature from "ol/Feature";
import Map from "ol/Map";
import Overlay from "ol/Overlay";
import View from "ol/View";
import { boundingExtent } from "ol/extent";
import LineString from "ol/geom/LineString";
import TileLayer from "ol/layer/Tile";
import VectorLayer from "ol/layer/Vector";
import { fromLonLat, toLonLat } from "ol/proj";
import OSM from "ol/source/OSM";
import VectorSource from "ol/source/Vector";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";

export interface RouteMapOptions {
  containerId: string;
  center?: [number, number];
  zoom?: number;
  onMapClick?: (lat: number, lng: number) => void;
}

export class DeliveryMap {
  private map: Map;
  private vectorSource: VectorSource;
  private overlays: Overlay[] = [];

  constructor(opts: RouteMapOptions) {
    this.vectorSource = new VectorSource();

    const tileLayer = new TileLayer({
      source: new OSM({
        attributions: "&copy; OpenStreetMap",
      }),
    });

    const routeLayer = new VectorLayer({
      source: this.vectorSource,
      style: new Style({
        stroke: new Stroke({
          color: "#2563eb",
          width: 5,
        }),
      }),
    });

    const initCenter = opts.center || [58.6005, 49.654];
    this.map = new Map({
      target: opts.containerId,
      layers: [tileLayer, routeLayer],
      view: new View({
        center: fromLonLat([initCenter[1], initCenter[0]]),
        zoom: opts.zoom || 12,
      }),
    });

    if (opts.onMapClick) {
      this.map.on("singleclick", (evt) => {
        const [lon, lat] = toLonLat(evt.coordinate);
        opts.onMapClick?.(Number(lat.toFixed(6)), Number(lon.toFixed(6)));
      });
    }

    setTimeout(() => this.map.updateSize(), 150);
  }

  private addMarker(lat: number, lng: number, html: string, cls: string, title: string): Overlay {
    const el = document.createElement("div");
    el.className = `ft-pin-badge ${cls}`;
    el.innerHTML = html;
    el.title = title;
    const overlay = new Overlay({
      element: el,
      position: fromLonLat([lng, lat]),
      positioning: "center-center",
      stopEvent: false,
    });
    this.map.addOverlay(overlay);
    this.overlays.push(overlay);
    return overlay;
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
    this.vectorSource.clear();
    this.overlays.forEach((o) => this.map.removeOverlay(o));
    this.overlays = [];

    const coords3857: number[][] = [];

    if (params.geometry && params.geometry.length >= 2) {
      const lineCoords = params.geometry.map((pt) => fromLonLat([pt[1], pt[0]]));
      this.vectorSource.addFeature(new Feature({ geometry: new LineString(lineCoords) }));
      lineCoords.forEach((c) => coords3857.push(c));
    }

    if (params.pickup) {
      this.addMarker(params.pickup[0], params.pickup[1], "А", "ft-pin-a", `Откуда: ${params.pickupLabel || "Точка А"}`);
      coords3857.push(fromLonLat([params.pickup[1], params.pickup[0]]));
    }

    if (params.delivery) {
      this.addMarker(params.delivery[0], params.delivery[1], "Б", "ft-pin-b", `Куда: ${params.deliveryLabel || "Точка Б"}`);
      coords3857.push(fromLonLat([params.delivery[1], params.delivery[0]]));
    }

    if (params.courier) {
      this.addMarker(
        params.courier[0],
        params.courier[1],
        '<i class="bi bi-truck"></i>',
        "ft-pin-courier",
        `Курьер: ${params.courierLabel || "На маршруте"}`
      );
      coords3857.push(fromLonLat([params.courier[1], params.courier[0]]));
    }

    if (coords3857.length >= 2) {
      this.map.getView().fit(boundingExtent(coords3857), {
        padding: [44, 44, 44, 44],
        maxZoom: 15,
        duration: 200,
      });
    } else if (coords3857.length === 1) {
      this.map.getView().setCenter(coords3857[0]);
      this.map.getView().setZoom(14);
    }
  }

  destroy(): void {
    this.overlays.forEach((o) => this.map.removeOverlay(o));
    this.overlays = [];
    this.map.setTarget(undefined);
  }
}
