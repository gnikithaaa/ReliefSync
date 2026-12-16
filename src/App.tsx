/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart3,
  Camera,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Crosshair,
  Delete,
  Droplets,
  Globe,
  HeartPulse,
  History,
  Home,
  MessageSquarePlus,
  MessageSquareWarning,
  Package,
  Plus,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Sparkles,
  Truck,
  Unlock,
  Upload,
  UserCheck,
  Users,
  Utensils,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

// ============================================================================
// TYPES & DOMAIN MODELS
// ============================================================================

type ResourceType = 'Clean Water' | 'Food Kits' | 'Medical Packs' | 'Shelter Tarps';
type SeverityLevel = 'Critical' | 'High' | 'Moderate';
type ScenarioId = 'godavari_floods_2026' | 'coastal_cyclone' | 'urban_earthquake';
type NetworkMode = 'online' | 'offline';
type LanguageCode = 'en' | 'te' | 'hi' | 'es';
type ActiveTab = 'overview' | 'intake' | 'redressal' | 'analytics' | 'audit';

interface CampNeed {
  requested: number;
  delivered: number;
}

interface ReliefCamp {
  id: string;
  name: string;
  sector: string;
  lat: number;
  lng: number;
  population: number;
  vulnerabilityIndex: number; // 0-20
  severity: SeverityLevel;
  leadId: string;
  sourceTag?: string;
  surplusRerouted?: number;
  needs: Record<ResourceType, CampNeed>;
}

interface WarehouseBatch {
  id: string;
  batchCode: string;
  resource: ResourceType;
  available: number;
  reserved: number;
  dispatched: number;
  auditMissing: number;
  daysToExpiry: number | null; // null = non-perishable; <= 5 = FEFO urgent
  expiryLabel: string;
  coldChain: boolean;
}

interface ScoreBreakdown {
  severityWeight: number; // max 35
  unmetRatioScore: number; // max 30
  vulnerabilityScore: number; // max 20
  fefoUrgencyScore: number; // max 15
  total: number; // 0-100
}

type AllocationStatus =
  | 'Pending Approval'
  | 'In-Transit'
  | 'Queued Offline — Pending Sync'
  | 'Verified — Complete'
  | 'Verified — Shortage Flagged'
  | 'Released';

interface GPSWaypoint {
  lat: number;
  lng: number;
  timestamp: string;
  note: string;
}

interface PhotoProof {
  dataUrl: string;
  fileName: string;
  stampText: string;
  status: 'Photo Synced' | 'Photo Queued Offline';
  capturedAt: string;
}

interface HandoverVerification {
  receiverId: string;
  receivedQty: number;
  damagedQty: number;
  missingQty: number;
  distanceMeters: number;
  gpsLat: number;
  gpsLng: number;
  geoFencePassed: boolean;
  pinVerified: boolean;
  witnessChecked: boolean;
  witnessNote: string;
  photoProof?: PhotoProof;
  verifiedAt: string;
  synced: boolean;
}

interface AllocationRecord {
  id: string;
  campId: string;
  campName: string;
  resource: ResourceType;
  warehouseBatchId: string;
  warehouseBatchCode: string;
  fefoPriority: boolean;
  coldChain: boolean;
  recommendedQty: number;
  approvedQty: number;
  backorderShortfall: number;
  priorityScore: number;
  scoreBreakdown: ScoreBreakdown;
  status: AllocationStatus;
  createdAt: string;
  batchId?: string;
  handoverPin?: string;
  driverId?: string;
  driverName?: string;
  campLeadId?: string;
  dispatchedAt?: string;
  truckProgress?: number; // 0-100
  truckLat?: number;
  truckLng?: number;
  waypoints?: GPSWaypoint[];
  wrongPinAttempts?: number;
  pinLocked?: boolean;
  handover?: HandoverVerification;
}

type TicketType = 'Complaint' | 'Query' | 'Feedback';
type TicketStatus = 'Open' | 'Escalated' | 'Resolved';

interface RedressalTicket {
  id: string;
  type: TicketType;
  status: TicketStatus;
  campId: string;
  campName: string;
  submittedBy: string;
  subject: string;
  description: string;
  resolutionNote?: string;
  createdAt: string;
  queuedOffline: boolean;
}

type AuditCategory =
  | 'ALLOCATION'
  | 'BACKORDER'
  | 'DISPATCH'
  | 'LOCK_RELEASE'
  | 'TRUCK_TRACKING'
  | 'HANDOVER'
  | 'SHORTAGE'
  | 'PHOTO_PROOF'
  | 'GEOFENCE_ALERT'
  | 'ROLE_BLOCK'
  | 'PIN_LOCKOUT'
  | 'SURPLUS_REROUTE'
  | 'TICKET'
  | 'INVENTORY'
  | 'OFFLINE_SYNC'
  | 'INTAKE_PARSER';

interface AuditEntry {
  id: string;
  seq: number;
  timestamp: string;
  category: AuditCategory;
  actor: string;
  summary: string;
  hash: string;
}

interface OfflineGeoFenceCacheEntry {
  campId: string;
  campName: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  cachedAt: string;
}

interface OfflineDispatchCacheEntry {
  allocationId: string;
  batchId: string;
  handoverPin: string;
  driverId: string;
  driverName: string;
  campLeadId: string;
  campId: string;
  resource: ResourceType;
  approvedQty: number;
  cachedAt: string;
}

interface ScenarioConfig {
  id: ScenarioId;
  name: string;
  regionLabel: string;
  hubName: string;
  hubLat: number;
  hubLng: number;
  initialBatches: WarehouseBatch[];
  initialCamps: ReliefCamp[];
  initialAllocations: AllocationRecord[];
  initialTickets: RedressalTicket[];
}

interface PersistedScenarioState {
  batches: WarehouseBatch[];
  camps: ReliefCamp[];
  allocations: AllocationRecord[];
  tickets: RedressalTicket[];
  auditLog: AuditEntry[];
  nextBatchSeq: number;
}

// ============================================================================
// CONSTANTS & PRESETS
// ============================================================================

const RESOURCES: ResourceType[] = [
  'Clean Water',
  'Food Kits',
  'Medical Packs',
  'Shelter Tarps',
];

const RESOURCE_UNIT: Record<ResourceType, string> = {
  'Clean Water': '10L Cans',
  'Food Kits': 'Kits',
  'Medical Packs': 'Packs',
  'Shelter Tarps': 'Tarps',
};

const SEVERITY_WEIGHT: Record<SeverityLevel, number> = {
  Critical: 35,
  High: 23,
  Moderate: 12,
};

const DRIVER_POOL = [
  { id: 'DRV-104', name: 'S. Venkatesh' },
  { id: 'DRV-218', name: 'K. Ramesh' },
  { id: 'DRV-309', name: 'M. Irfan' },
  { id: 'DRV-412', name: 'P. Nagaraju' },
  { id: 'DRV-517', name: 'A. Srinivas' },
];

const GEOFENCE_RADIUS_METERS = 150;

const SAMPLE_FIELD_MESSAGES = [
  {
    label: 'Telugu / English SMS — Rampur School',
    text: 'Anna Rampur school lo 200 mandi unnaru, water aypoyindi, 5 kids ki fever and food kuda ledu',
  },
  {
    label: 'Flood Cutoff — Tallarevu Panchayat',
    text: 'URGENT from Tallarevu Panchayat: 450 people stranded near embankment, flooded roofs, need shelter tarps, clean water and medical kits for elderly',
  },
  {
    label: 'Update Existing — Konaseema Delta Camp',
    text: 'Update from Konaseema Delta Camp: 180 additional people arrived by boat, need clean water and medical packs urgently for fever cases',
  },
];

const SCENARIOS: Record<ScenarioId, ScenarioConfig> = {
  godavari_floods_2026: {
    id: 'godavari_floods_2026',
    name: 'Godavari Basin Monsoon Floods 2026',
    regionLabel: 'East Godavari & Konaseema Delta',
    hubName: 'Rajahmundry Central Logistics Hub',
    hubLat: 17.0005,
    hubLng: 81.804,
    initialBatches: [
      {
        id: 'WB-101',
        batchCode: 'CW-FEFO-01',
        resource: 'Clean Water',
        available: 520,
        reserved: 0,
        dispatched: 180,
        auditMissing: 0,
        daysToExpiry: 3,
        expiryLabel: '3d · Near Expiry',
        coldChain: false,
      },
      {
        id: 'WB-102',
        batchCode: 'CW-STD-02',
        resource: 'Clean Water',
        available: 650,
        reserved: 0,
        dispatched: 120,
        auditMissing: 0,
        daysToExpiry: 45,
        expiryLabel: '45d Shelf-Life',
        coldChain: false,
      },
      {
        id: 'WB-103',
        batchCode: 'FK-FEFO-01',
        resource: 'Food Kits',
        available: 480,
        reserved: 0,
        dispatched: 150,
        auditMissing: 0,
        daysToExpiry: 4,
        expiryLabel: '4d · Perishable',
        coldChain: false,
      },
      {
        id: 'WB-104',
        batchCode: 'FK-STD-02',
        resource: 'Food Kits',
        available: 620,
        reserved: 0,
        dispatched: 100,
        auditMissing: 0,
        daysToExpiry: 60,
        expiryLabel: '60d Shelf-Life',
        coldChain: false,
      },
      {
        id: 'WB-105',
        batchCode: 'MED-CC-01',
        resource: 'Medical Packs',
        available: 190,
        reserved: 0,
        dispatched: 140,
        auditMissing: 0,
        daysToExpiry: 5,
        expiryLabel: '5d · Urgent',
        coldChain: true,
      },
      {
        id: 'WB-106',
        batchCode: 'MED-STD-02',
        resource: 'Medical Packs',
        available: 160,
        reserved: 0,
        dispatched: 40,
        auditMissing: 0,
        daysToExpiry: 120,
        expiryLabel: '120d Shelf-Life',
        coldChain: false,
      },
      {
        id: 'WB-107',
        batchCode: 'SHL-DUR-01',
        resource: 'Shelter Tarps',
        available: 640,
        reserved: 0,
        dispatched: 200,
        auditMissing: 0,
        daysToExpiry: null,
        expiryLabel: 'Non-Perishable',
        coldChain: false,
      },
    ],
    initialCamps: [
      {
        id: 'CMP-101',
        name: 'Konaseema Delta Camp',
        sector: 'Zone A · Island Cut-off',
        lat: 16.582,
        lng: 82.008,
        population: 4200,
        vulnerabilityIndex: 19,
        severity: 'Critical',
        leadId: 'LEAD-R.Naidu',
        needs: {
          'Clean Water': { requested: 950, delivered: 220 },
          'Food Kits': { requested: 780, delivered: 180 },
          'Medical Packs': { requested: 320, delivered: 60 },
          'Shelter Tarps': { requested: 410, delivered: 110 },
        },
      },
      {
        id: 'CMP-102',
        name: 'Devipatnam Highland Shelter',
        sector: 'Zone B · Submergence Ridge',
        lat: 17.345,
        lng: 81.692,
        population: 2850,
        vulnerabilityIndex: 20,
        severity: 'Critical',
        leadId: 'LEAD-S.Devi',
        needs: {
          'Clean Water': { requested: 680, delivered: 100 },
          'Food Kits': { requested: 520, delivered: 90 },
          'Medical Packs': { requested: 240, delivered: 40 },
          'Shelter Tarps': { requested: 320, delivered: 50 },
        },
      },
      {
        id: 'CMP-103',
        name: 'Polavaram Relief Sector 4',
        sector: 'Zone C · Embankment',
        lat: 17.246,
        lng: 81.644,
        population: 3400,
        vulnerabilityIndex: 15,
        severity: 'High',
        leadId: 'LEAD-K.Varma',
        needs: {
          'Clean Water': { requested: 620, delivered: 100 },
          'Food Kits': { requested: 560, delivered: 80 },
          'Medical Packs': { requested: 160, delivered: 20 },
          'Shelter Tarps': { requested: 260, delivered: 40 },
        },
      },
      {
        id: 'CMP-104',
        name: 'Amalapuram Civic Grounds',
        sector: 'Zone D · Staging Ground',
        lat: 16.648,
        lng: 81.964,
        population: 2100,
        vulnerabilityIndex: 12,
        severity: 'High',
        leadId: 'LEAD-M.Rao',
        needs: {
          'Clean Water': { requested: 450, delivered: 0 },
          'Food Kits': { requested: 380, delivered: 0 },
          'Medical Packs': { requested: 110, delivered: 0 },
          'Shelter Tarps': { requested: 190, delivered: 0 },
        },
      },
      {
        id: 'CMP-105',
        name: 'Kovvur Riverbank Station',
        sector: 'Zone E · West Bank',
        lat: 17.012,
        lng: 81.687,
        population: 1450,
        vulnerabilityIndex: 9,
        severity: 'Moderate',
        leadId: 'LEAD-P.Reddy',
        needs: {
          'Clean Water': { requested: 300, delivered: 120 },
          'Food Kits': { requested: 260, delivered: 80 },
          'Medical Packs': { requested: 80, delivered: 20 },
          'Shelter Tarps': { requested: 140, delivered: 40 },
        },
      },
    ],
    initialAllocations: [
      {
        id: 'AL-1001',
        campId: 'CMP-101',
        campName: 'Konaseema Delta Camp',
        resource: 'Medical Packs',
        warehouseBatchId: 'WB-105',
        warehouseBatchCode: 'MED-CC-01',
        fefoPriority: true,
        coldChain: true,
        recommendedQty: 140,
        approvedQty: 140,
        backorderShortfall: 0,
        priorityScore: 93,
        scoreBreakdown: {
          severityWeight: 35,
          unmetRatioScore: 24,
          vulnerabilityScore: 19,
          fefoUrgencyScore: 15,
          total: 93,
        },
        status: 'In-Transit',
        createdAt: '2026-12-16 06:15',
        batchId: 'RLF-401',
        handoverPin: '482915',
        driverId: 'DRV-104',
        driverName: 'S. Venkatesh',
        campLeadId: 'LEAD-R.Naidu',
        dispatchedAt: '2026-12-16 06:22',
        truckProgress: 74,
        truckLat: 16.6908,
        truckLng: 81.9549,
        wrongPinAttempts: 0,
        pinLocked: false,
        waypoints: [
          { lat: 17.0005, lng: 81.804, timestamp: '06:22:10', note: 'Departed Rajahmundry Hub' },
          { lat: 16.824, lng: 81.891, timestamp: '06:48:35', note: 'Crossed Ravulapalem Bridge' },
          { lat: 16.6908, lng: 81.9549, timestamp: '07:11:04', note: 'Approaching Konaseema Sector' },
        ],
      },
    ],
    initialTickets: [
      {
        id: 'TKT-101',
        type: 'Query',
        status: 'Open',
        campId: 'CMP-102',
        campName: 'Devipatnam Highland Shelter',
        submittedBy: 'LEAD-S.Devi',
        subject: 'Request 25 Pediatric ORS & Insulin Cold-Chain Packs',
        description:
          'Twelve elderly residents and 8 infants require temperature-controlled insulin and ORS sachets before nightfall.',
        createdAt: '2026-12-16 06:40:12',
        queuedOffline: false,
      },
      {
        id: 'TKT-102',
        type: 'Complaint',
        status: 'Escalated',
        campId: 'CMP-103',
        campName: 'Polavaram Relief Sector 4',
        submittedBy: 'Volunteer K. Anil',
        subject: 'Damaged outer cartons on prior barge drop',
        description:
          '14 food cartons arrived waterlogged due to torn tarpaulin cover on feeder boat. Request replacement inspection.',
        createdAt: '2026-12-16 06:52:08',
        queuedOffline: false,
      },
    ],
  },
  coastal_cyclone: {
    id: 'coastal_cyclone',
    name: 'Coastal Cyclone Surge',
    regionLabel: 'Visakhapatnam Coastal Corridor',
    hubName: 'Visakhapatnam Port Relief Depot',
    hubLat: 17.6868,
    hubLng: 83.2185,
    initialBatches: [
      {
        id: 'WB-201',
        batchCode: 'CW-CYC-01',
        resource: 'Clean Water',
        available: 700,
        reserved: 0,
        dispatched: 200,
        auditMissing: 0,
        daysToExpiry: 3,
        expiryLabel: '3d · Near Expiry',
        coldChain: false,
      },
      {
        id: 'WB-202',
        batchCode: 'CW-CYC-02',
        resource: 'Clean Water',
        available: 900,
        reserved: 0,
        dispatched: 100,
        auditMissing: 0,
        daysToExpiry: 30,
        expiryLabel: '30d Shelf-Life',
        coldChain: false,
      },
      {
        id: 'WB-203',
        batchCode: 'FK-CYC-01',
        resource: 'Food Kits',
        available: 540,
        reserved: 0,
        dispatched: 180,
        auditMissing: 0,
        daysToExpiry: 2,
        expiryLabel: '2d · FEFO Urgent',
        coldChain: false,
      },
      {
        id: 'WB-204',
        batchCode: 'MED-CC-CYC',
        resource: 'Medical Packs',
        available: 380,
        reserved: 0,
        dispatched: 90,
        auditMissing: 0,
        daysToExpiry: 4,
        expiryLabel: '4d · Urgent',
        coldChain: true,
      },
      {
        id: 'WB-205',
        batchCode: 'SHL-CYC-01',
        resource: 'Shelter Tarps',
        available: 820,
        reserved: 0,
        dispatched: 200,
        auditMissing: 0,
        daysToExpiry: null,
        expiryLabel: 'Non-Perishable',
        coldChain: false,
      },
    ],
    initialCamps: [
      {
        id: 'CMP-201',
        name: 'Yarada Harbor Ridge Camp',
        sector: 'Coastal Sector 1 · Surge Line',
        lat: 17.656,
        lng: 83.271,
        population: 3900,
        vulnerabilityIndex: 19,
        severity: 'Critical',
        leadId: 'LEAD-T.Sarma',
        needs: {
          'Clean Water': { requested: 860, delivered: 150 },
          'Food Kits': { requested: 720, delivered: 120 },
          'Medical Packs': { requested: 260, delivered: 40 },
          'Shelter Tarps': { requested: 480, delivered: 140 },
        },
      },
      {
        id: 'CMP-202',
        name: 'Bheemunipatnam Fishing Hamlet',
        sector: 'Coastal Sector 2 · North Spit',
        lat: 17.89,
        lng: 83.452,
        population: 3100,
        vulnerabilityIndex: 18,
        severity: 'Critical',
        leadId: 'LEAD-A.Kumari',
        needs: {
          'Clean Water': { requested: 710, delivered: 90 },
          'Food Kits': { requested: 640, delivered: 100 },
          'Medical Packs': { requested: 220, delivered: 30 },
          'Shelter Tarps': { requested: 390, delivered: 60 },
        },
      },
      {
        id: 'CMP-203',
        name: 'Pudimadaka Cyclone Shelter',
        sector: 'Coastal Sector 3 · South Bay',
        lat: 17.493,
        lng: 83.005,
        population: 2450,
        vulnerabilityIndex: 15,
        severity: 'High',
        leadId: 'LEAD-N.Babu',
        needs: {
          'Clean Water': { requested: 540, delivered: 60 },
          'Food Kits': { requested: 490, delivered: 60 },
          'Medical Packs': { requested: 150, delivered: 20 },
          'Shelter Tarps': { requested: 290, delivered: 40 },
        },
      },
      {
        id: 'CMP-204',
        name: 'Gajuwaka Municipal School',
        sector: 'Inland Sector 4 · Evacuation Hub',
        lat: 17.73,
        lng: 83.149,
        population: 1850,
        vulnerabilityIndex: 10,
        severity: 'Moderate',
        leadId: 'LEAD-V.Prasad',
        needs: {
          'Clean Water': { requested: 360, delivered: 110 },
          'Food Kits': { requested: 320, delivered: 90 },
          'Medical Packs': { requested: 90, delivered: 20 },
          'Shelter Tarps': { requested: 160, delivered: 40 },
        },
      },
    ],
    initialAllocations: [
      {
        id: 'AL-2001',
        campId: 'CMP-201',
        campName: 'Yarada Harbor Ridge Camp',
        resource: 'Shelter Tarps',
        warehouseBatchId: 'WB-205',
        warehouseBatchCode: 'SHL-CYC-01',
        fefoPriority: false,
        coldChain: false,
        recommendedQty: 200,
        approvedQty: 200,
        backorderShortfall: 0,
        priorityScore: 76,
        scoreBreakdown: {
          severityWeight: 35,
          unmetRatioScore: 22,
          vulnerabilityScore: 19,
          fefoUrgencyScore: 0,
          total: 76,
        },
        status: 'In-Transit',
        createdAt: '2026-12-16 05:45',
        batchId: 'RLF-502',
        handoverPin: '739204',
        driverId: 'DRV-218',
        driverName: 'K. Ramesh',
        campLeadId: 'LEAD-T.Sarma',
        dispatchedAt: '2026-12-16 05:53',
        truckProgress: 82,
        truckLat: 17.6615,
        truckLng: 83.2615,
        wrongPinAttempts: 0,
        pinLocked: false,
        waypoints: [
          { lat: 17.6868, lng: 83.2185, timestamp: '05:53:00', note: 'Departed Port Depot' },
          { lat: 17.6615, lng: 83.2615, timestamp: '06:18:12', note: 'Climbing Yarada Ridge Road' },
        ],
      },
    ],
    initialTickets: [
      {
        id: 'TKT-201',
        type: 'Feedback',
        status: 'Resolved',
        campId: 'CMP-204',
        campName: 'Gajuwaka Municipal School',
        submittedBy: 'LEAD-V.Prasad',
        subject: 'Early water tanker arrival confirmed',
        description: 'First water batch distributed cleanly to 1,850 evacuees with zero crowding.',
        resolutionNote: 'Logged and verified by Hub Coordinator.',
        createdAt: '2026-12-16 06:10:00',
        queuedOffline: false,
      },
    ],
  },
  urban_earthquake: {
    id: 'urban_earthquake',
    name: 'Urban Earthquake Relief',
    regionLabel: 'Kachchh Structural Response Grid',
    hubName: 'Bhuj Regional Command Hub',
    hubLat: 23.242,
    hubLng: 69.6669,
    initialBatches: [
      {
        id: 'WB-301',
        batchCode: 'CW-EQ-01',
        resource: 'Clean Water',
        available: 850,
        reserved: 0,
        dispatched: 260,
        auditMissing: 0,
        daysToExpiry: 20,
        expiryLabel: '20d Shelf-Life',
        coldChain: false,
      },
      {
        id: 'WB-302',
        batchCode: 'FK-EQ-01',
        resource: 'Food Kits',
        available: 640,
        reserved: 0,
        dispatched: 240,
        auditMissing: 0,
        daysToExpiry: 4,
        expiryLabel: '4d · Near Expiry',
        coldChain: false,
      },
      {
        id: 'WB-303',
        batchCode: 'MED-CC-EQ',
        resource: 'Medical Packs',
        available: 290,
        reserved: 0,
        dispatched: 180,
        auditMissing: 0,
        daysToExpiry: 3,
        expiryLabel: '3d · Blood/Trauma',
        coldChain: true,
      },
      {
        id: 'WB-304',
        batchCode: 'SHL-EQ-01',
        resource: 'Shelter Tarps',
        available: 710,
        reserved: 0,
        dispatched: 210,
        auditMissing: 0,
        daysToExpiry: null,
        expiryLabel: 'Non-Perishable',
        coldChain: false,
      },
    ],
    initialCamps: [
      {
        id: 'CMP-301',
        name: 'Anjar Old Town Trauma Camp',
        sector: 'Grid 01 · Masonry Collapse',
        lat: 23.112,
        lng: 70.028,
        population: 4600,
        vulnerabilityIndex: 20,
        severity: 'Critical',
        leadId: 'LEAD-H.Patel',
        needs: {
          'Clean Water': { requested: 900, delivered: 140 },
          'Food Kits': { requested: 810, delivered: 120 },
          'Medical Packs': { requested: 380, delivered: 110 },
          'Shelter Tarps': { requested: 540, delivered: 120 },
        },
      },
      {
        id: 'CMP-302',
        name: 'Bhachau Rail Yard Staging',
        sector: 'Grid 02 · Fracture Corridor',
        lat: 23.293,
        lng: 70.344,
        population: 3300,
        vulnerabilityIndex: 17,
        severity: 'Critical',
        leadId: 'LEAD-J.Solanki',
        needs: {
          'Clean Water': { requested: 690, delivered: 120 },
          'Food Kits': { requested: 600, delivered: 120 },
          'Medical Packs': { requested: 290, delivered: 70 },
          'Shelter Tarps': { requested: 410, delivered: 90 },
        },
      },
      {
        id: 'CMP-303',
        name: 'Rapar Sector 2 Field Triage',
        sector: 'Grid 03 · Highway Cut',
        lat: 23.573,
        lng: 70.642,
        population: 2200,
        vulnerabilityIndex: 14,
        severity: 'High',
        leadId: 'LEAD-D.Jadeja',
        needs: {
          'Clean Water': { requested: 480, delivered: 0 },
          'Food Kits': { requested: 420, delivered: 0 },
          'Medical Packs': { requested: 190, delivered: 0 },
          'Shelter Tarps': { requested: 280, delivered: 0 },
        },
      },
      {
        id: 'CMP-304',
        name: 'Mundra School Grounds',
        sector: 'Grid 04 · South Perimeter',
        lat: 22.839,
        lng: 69.724,
        population: 1600,
        vulnerabilityIndex: 10,
        severity: 'Moderate',
        leadId: 'LEAD-M.Shah',
        needs: {
          'Clean Water': { requested: 320, delivered: 100 },
          'Food Kits': { requested: 290, delivered: 80 },
          'Medical Packs': { requested: 110, delivered: 30 },
          'Shelter Tarps': { requested: 170, delivered: 40 },
        },
      },
    ],
    initialAllocations: [
      {
        id: 'AL-3001',
        campId: 'CMP-301',
        campName: 'Anjar Old Town Trauma Camp',
        resource: 'Medical Packs',
        warehouseBatchId: 'WB-303',
        warehouseBatchCode: 'MED-CC-EQ',
        fefoPriority: true,
        coldChain: true,
        recommendedQty: 180,
        approvedQty: 180,
        backorderShortfall: 0,
        priorityScore: 91,
        scoreBreakdown: {
          severityWeight: 35,
          unmetRatioScore: 21,
          vulnerabilityScore: 20,
          fefoUrgencyScore: 15,
          total: 91,
        },
        status: 'In-Transit',
        createdAt: '2026-12-16 06:05',
        batchId: 'RLF-603',
        handoverPin: '614829',
        driverId: 'DRV-309',
        driverName: 'M. Irfan',
        campLeadId: 'LEAD-H.Patel',
        dispatchedAt: '2026-12-16 06:12',
        truckProgress: 65,
        truckLat: 23.1575,
        truckLng: 69.9016,
        wrongPinAttempts: 0,
        pinLocked: false,
        waypoints: [
          { lat: 23.242, lng: 69.6669, timestamp: '06:12:00', note: 'Departed Bhuj Hub' },
          { lat: 23.1575, lng: 69.9016, timestamp: '06:34:20', note: 'Highway NH-41 Corridor' },
        ],
      },
    ],
    initialTickets: [
      {
        id: 'TKT-301',
        type: 'Query',
        status: 'Open',
        campId: 'CMP-301',
        campName: 'Anjar Old Town Trauma Camp',
        submittedBy: 'LEAD-H.Patel',
        subject: 'Cold-chain ice-pack replenishment needed',
        description: 'Trauma unit requires chilled transport verification for blood & tetanus kits.',
        createdAt: '2026-12-16 06:28:15',
        queuedOffline: false,
      },
    ],
  },
};

// ============================================================================
// UTILITY FUNCTIONS (GEO-FENCE, PRIORITY, FEFO, NLP PARSER, PHOTO STAMP)
// ============================================================================

function nowTimestamp(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const sec = String(d.getSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}:${sec}`;
}

function nowTimeShort(): string {
  return nowTimestamp().slice(11);
}

function computeIntegrityHash(prevHash: string, seq: number, summary: string): string {
  const input = `${prevHash}|${seq}|${summary}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0').toUpperCase();
}

function haversineDistanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

function interpolateLatLng(
  hubLat: number,
  hubLng: number,
  campLat: number,
  campLng: number,
  progressPct: number
): { lat: number; lng: number } {
  const t = Math.max(0, Math.min(100, progressPct)) / 100;
  const offset = t >= 0.99 ? 0.00022 : 0;
  return {
    lat: Number((hubLat + (campLat - hubLat) * t + offset).toFixed(5)),
    lng: Number((hubLng + (campLng - hubLng) * t + offset * 0.7).toFixed(5)),
  };
}

function isFefoBatch(batch: WarehouseBatch): boolean {
  return batch.daysToExpiry !== null && batch.daysToExpiry <= 5;
}

function calculatePriorityScore(
  severity: SeverityLevel,
  requested: number,
  unmet: number,
  vulnerabilityIndex: number,
  hasFefoSupply: boolean
): ScoreBreakdown {
  const severityWeight = SEVERITY_WEIGHT[severity];
  const ratio = requested > 0 ? Math.max(0, Math.min(1, unmet / requested)) : 0;
  const unmetRatioScore = Math.round(ratio * 30);
  const vulnerabilityScore = Math.max(0, Math.min(20, Math.round(vulnerabilityIndex)));
  const fefoUrgencyScore = hasFefoSupply ? 15 : 0;
  const total = Math.min(
    100,
    severityWeight + unmetRatioScore + vulnerabilityScore + fefoUrgencyScore
  );
  return {
    severityWeight,
    unmetRatioScore,
    vulnerabilityScore,
    fefoUrgencyScore,
    total,
  };
}

function generatePin6(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function generateStampedUnloadPhoto(
  batchId: string,
  campName: string,
  resource: string,
  gpsLabel: string,
  timestamp: string
): string {
  const canvas = document.createElement('canvas');
  canvas.width = 520;
  canvas.height = 300;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // Tactical warehouse unload visual scene
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, 520, 300);

  // Subtle grid
  ctx.strokeStyle = 'rgba(148,163,184,0.12)';
  ctx.lineWidth = 1;
  for (let x = 0; x < 520; x += 26) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 300);
    ctx.stroke();
  }
  for (let y = 0; y < 300; y += 26) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(520, y);
    ctx.stroke();
  }

  // Relief pallets illustration
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(40, 210, 440, 26);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(65, 115, 115, 95);
  ctx.fillStyle = '#0369a1';
  ctx.fillRect(195, 95, 125, 115);
  ctx.fillStyle = '#0ea5e9';
  ctx.fillRect(335, 125, 115, 85);

  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 2;
  ctx.strokeRect(65, 115, 115, 95);
  ctx.strokeRect(195, 95, 125, 115);
  ctx.strokeRect(335, 125, 115, 85);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 13px monospace';
  ctx.fillText('PALLET A', 90, 165);
  ctx.fillText('PALLET B', 225, 155);
  ctx.fillText('PALLET C', 360, 170);

  // Geo-tag watermark overlay
  ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
  ctx.fillRect(12, 12, 496, 68);
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(12, 12, 496, 68);

  ctx.fillStyle = '#34d399';
  ctx.font = 'bold 12px monospace';
  ctx.fillText(`GEO-TAGGED RELIEF UNLOAD PROOF · ${batchId}`, 24, 34);
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '11px monospace';
  ctx.fillText(`${campName} · ${resource}`, 24, 52);
  ctx.fillText(`${gpsLabel} · ${timestamp}`, 24, 69);

  return canvas.toDataURL('image/png');
}

function storageKey(scenarioId: ScenarioId): string {
  return `reliefsync_v3_state_${scenarioId}`;
}

function geoCacheKey(scenarioId: ScenarioId): string {
  return `reliefsync_v3_geofence_${scenarioId}`;
}

function dispatchCacheKey(scenarioId: ScenarioId): string {
  return `reliefsync_v3_dispatch_${scenarioId}`;
}

function createInitialState(scenario: ScenarioConfig): PersistedScenarioState {
  const batches: WarehouseBatch[] = JSON.parse(JSON.stringify(scenario.initialBatches));
  const camps: ReliefCamp[] = JSON.parse(JSON.stringify(scenario.initialCamps));
  const allocations: AllocationRecord[] = JSON.parse(JSON.stringify(scenario.initialAllocations));
  const tickets: RedressalTicket[] = JSON.parse(JSON.stringify(scenario.initialTickets));

  const h1 = computeIntegrityHash('GENESIS', 1, `Initialized scenario: ${scenario.name}`);
  const h2 = computeIntegrityHash(
    h1,
    2,
    `Dispatched ${allocations[0]?.batchId ?? 'N/A'} with FEFO & Cold-Chain tracking`
  );

  const auditLog: AuditEntry[] = [
    {
      id: 'AUD-1',
      seq: 1,
      timestamp: '2026-12-16 06:00:00',
      category: 'INTAKE_PARSER',
      actor: 'System Bootstrap',
      summary: `Initialized "${scenario.name}" with ${camps.length} camps, ${batches.length} FEFO/Cold-Chain batches, ${tickets.length} redressal ticket(s), and 150m geo-fences cached.`,
      hash: h1,
    },
    ...(allocations[0]
      ? [
          {
            id: 'AUD-2',
            seq: 2,
            timestamp: (allocations[0].dispatchedAt ?? '2026-12-16 06:15') + ':00',
            category: 'DISPATCH' as AuditCategory,
            actor: 'Coordinator Alpha',
            summary: `Dispatched ${allocations[0].approvedQty} ${allocations[0].resource} (${allocations[0].warehouseBatchCode}) to ${allocations[0].campName} · Batch ${allocations[0].batchId} · Driver ${allocations[0].driverId}.`,
            hash: h2,
          },
        ]
      : []),
  ];

  return {
    batches,
    camps,
    allocations,
    tickets,
    auditLog,
    nextBatchSeq: 412,
  };
}

function syncLocalOfflineCaches(
  scenarioId: ScenarioId,
  camps: ReliefCamp[],
  allocations: AllocationRecord[]
) {
  try {
    const geoCache: Record<string, OfflineGeoFenceCacheEntry> = {};
    for (const c of camps) {
      geoCache[c.id] = {
        campId: c.id,
        campName: c.name,
        lat: c.lat,
        lng: c.lng,
        radiusMeters: GEOFENCE_RADIUS_METERS,
        cachedAt: nowTimestamp(),
      };
    }
    localStorage.setItem(geoCacheKey(scenarioId), JSON.stringify(geoCache));

    const dispatchCache: Record<string, OfflineDispatchCacheEntry> = {};
    for (const a of allocations) {
      if (
        (a.status === 'In-Transit' || a.status === 'Queued Offline — Pending Sync') &&
        a.batchId &&
        a.handoverPin &&
        a.driverId &&
        a.campLeadId
      ) {
        dispatchCache[a.id] = {
          allocationId: a.id,
          batchId: a.batchId,
          handoverPin: a.handoverPin,
          driverId: a.driverId,
          driverName: a.driverName ?? 'Field Driver',
          campLeadId: a.campLeadId,
          campId: a.campId,
          resource: a.resource,
          approvedQty: a.approvedQty,
          cachedAt: nowTimestamp(),
        };
      }
    }
    localStorage.setItem(dispatchCacheKey(scenarioId), JSON.stringify(dispatchCache));
  } catch {
    // Ignore storage failures
  }
}

// ============================================================================
// UNSTRUCTURED FIELD MESSAGE PARSER (TELUGU / ENGLISH)
// ============================================================================

interface ParsedFieldMessage {
  location: string;
  headcount: number;
  severity: SeverityLevel;
  vulnerabilityIndex: number;
  detectedItems: ResourceType[];
  needs: Record<ResourceType, CampNeed>;
  cues: string[];
}

function parseFieldMessage(rawText: string): ParsedFieldMessage {
  const text = rawText.trim();
  const lower = text.toLowerCase();

  let headcount = 150;
  const countMatch =
    lower.match(/(\d{2,5})\s*(?:mandi|people|ppl|persons|members|families|janam|adults|additional)/i) ||
    lower.match(/(?:about|around|nearly|approx)?\s*(\d{2,5})\s*(?:at|in|lo|affected|stranded)/i) ||
    lower.match(/\b(\d{2,5})\b/);
  if (countMatch) {
    const val = parseInt(countMatch[1], 10);
    if (!Number.isNaN(val) && val >= 10 && val <= 50000) headcount = val;
  }

  let location = 'Forward Field Shelter';
  const locPatterns = [
    /(?:anna|urgent|sos|msg|message|update|from|at|near)?\s*([A-Za-z]+(?:\s+[A-Za-z]+){0,2})\s+(?:school|panchayat|colony|camp|shelter|center|centre|college|temple|grounds|ward|hamlet|delta camp)/i,
    /(?:from|at|near)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2})/,
    /^([A-Za-z]{3,16})\s+(?:lo|mein|me|near)/i,
  ];
  for (const pat of locPatterns) {
    const m = text.match(pat);
    if (m) {
      const chunk = m[0]
        .replace(/^(?:anna|urgent|sos|msg|message|update|from|at|near)\s+/i, '')
        .trim();
      if (chunk.length >= 3) {
        location = chunk
          .split(/\s+/)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
          .join(' ');
        break;
      }
    }
  }

  const cues: string[] = [];
  const detectedItems: ResourceType[] = [];

  if (/(water|neellu|neeru|paani|drinking|thirst|aypoyindi)/i.test(lower)) {
    detectedItems.push('Clean Water');
    cues.push('Water scarcity');
  }
  if (/(food|rice|annam|biscuits|hungry|ration|tindi|khana|kuda ledu)/i.test(lower)) {
    detectedItems.push('Food Kits');
    cues.push('Food shortage');
  }
  if (/(fever|sick|kids|medical|medicine|doctor|injury|injuries|bleeding|ors|tablet|health)/i.test(lower)) {
    detectedItems.push('Medical Packs');
    cues.push('Medical / Pediatric fever');
  }
  if (/(tarp|shelter|roof|tent|rain|flooded|stranded|varsham|collapsed)/i.test(lower)) {
    detectedItems.push('Shelter Tarps');
    cues.push('Shelter / Exposure');
  }

  if (detectedItems.length === 0) {
    detectedItems.push('Clean Water', 'Food Kits');
    cues.push('Default emergency baseline');
  }

  let severity: SeverityLevel = 'Moderate';
  let vulnerabilityIndex = 12;

  const hasCriticalCue =
    /(aypoyindi|stranded|flooded|collapsed|fever|bleeding|urgent|kids|babies|pregnant|elderly|no water)/i.test(
      lower
    );
  if (
    hasCriticalCue ||
    (detectedItems.includes('Clean Water') && detectedItems.includes('Medical Packs'))
  ) {
    severity = 'Critical';
    vulnerabilityIndex = 18;
  } else if (headcount >= 250 || detectedItems.length >= 2) {
    severity = 'High';
    vulnerabilityIndex = 15;
  }

  if (/(kids|children|infant|elderly|pregnant)/i.test(lower)) {
    vulnerabilityIndex = Math.min(20, vulnerabilityIndex + 2);
    cues.push('Vulnerable demographic');
  }

  const needs: Record<ResourceType, CampNeed> = {
    'Clean Water': {
      requested: detectedItems.includes('Clean Water') ? Math.max(60, Math.round(headcount * 0.8)) : 0,
      delivered: 0,
    },
    'Food Kits': {
      requested: detectedItems.includes('Food Kits') ? Math.max(50, Math.round(headcount * 0.65)) : 0,
      delivered: 0,
    },
    'Medical Packs': {
      requested: detectedItems.includes('Medical Packs') ? Math.max(25, Math.round(headcount * 0.25)) : 0,
      delivered: 0,
    },
    'Shelter Tarps': {
      requested: detectedItems.includes('Shelter Tarps') ? Math.max(30, Math.round(headcount * 0.35)) : 0,
      delivered: 0,
    },
  };

  return {
    location,
    headcount,
    severity,
    vulnerabilityIndex,
    detectedItems,
    needs,
    cues,
  };
}

// ============================================================================
// UI STYLE HELPERS
// ============================================================================

function severityClasses(sev: SeverityLevel): { text: string; bg: string; border: string; dotHex: string } {
  switch (sev) {
    case 'Critical':
      return { text: 'text-rose-400', bg: 'bg-rose-500/10', border: 'border-rose-500/30', dotHex: '#fb7185' };
    case 'High':
      return { text: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/30', dotHex: '#fbbf24' };
    case 'Moderate':
      return { text: 'text-sky-400', bg: 'bg-sky-500/10', border: 'border-sky-500/30', dotHex: '#38bdf8' };
  }
}

function ResourceIcon({ resource, className = 'w-4 h-4' }: { resource: ResourceType; className?: string }) {
  switch (resource) {
    case 'Clean Water':
      return <Droplets className={className} />;
    case 'Food Kits':
      return <Utensils className={className} />;
    case 'Medical Packs':
      return <HeartPulse className={className} />;
    case 'Shelter Tarps':
      return <Home className={className} />;
  }
}

function statusBadgeStyle(status: AllocationStatus): string {
  switch (status) {
    case 'Pending Approval':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'In-Transit':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
    case 'Queued Offline — Pending Sync':
      return 'bg-orange-500/15 text-orange-300 border-orange-500/40';
    case 'Verified — Complete':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'Verified — Shortage Flagged':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/40';
    case 'Released':
      return 'bg-slate-800 text-slate-400 border-slate-700';
  }
}

// ============================================================================
// MAIN APPLICATION COMPONENT
// ============================================================================

export default function ReliefSyncAI() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>('godavari_floods_2026');
  const [networkMode, setNetworkMode] = useState<NetworkMode>('online');
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedCampId, setSelectedCampId] = useState<string | null>(null);
  const [briefLang, setBriefLang] = useState<LanguageCode>('en');
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [lastSyncTimestamp, setLastSyncTimestamp] = useState<string>(() => nowTimestamp());

  // Modals
  const [showRegisterCampModal, setShowRegisterCampModal] = useState(false);
  const [showAddStockModal, setShowAddStockModal] = useState(false);
  const [handoverTargetId, setHandoverTargetId] = useState<string | null>(null);
  const [surplusTargetCampId, setSurplusTargetCampId] = useState<string | null>(null);
  const [photoPreviewRecord, setPhotoPreviewRecord] = useState<AllocationRecord | null>(null);

  // Smart Field Message Parser State
  const [fieldMessageInput, setFieldMessageInput] = useState(SAMPLE_FIELD_MESSAGES[0].text);
  const [parsedPreview, setParsedPreview] = useState<ParsedFieldMessage | null>(() =>
    parseFieldMessage(SAMPLE_FIELD_MESSAGES[0].text)
  );

  // Filters
  const [campSearch, setCampSearch] = useState('');
  const [severityFilter, setSeverityFilter] = useState<'All' | SeverityLevel>('All');
  const [auditFilter, setAuditFilter] = useState<'ALL' | AuditCategory>('ALL');
  const [ticketFilter, setTicketFilter] = useState<'All' | TicketStatus>('All');

  // Redressal Ticket Creation State
  const [newTicketType, setNewTicketType] = useState<TicketType>('Complaint');
  const [newTicketCampId, setNewTicketCampId] = useState('');
  const [newTicketActor, setNewTicketActor] = useState('Camp Volunteer');
  const [newTicketSubject, setNewTicketSubject] = useState('');
  const [newTicketDesc, setNewTicketDesc] = useState('');
  const [resolutionDrafts, setResolutionDrafts] = useState<Record<string, string>>({});

  const scenario = SCENARIOS[scenarioId];

  const [state, setState] = useState<PersistedScenarioState>(() => {
    try {
      const raw = localStorage.getItem(storageKey('godavari_floods_2026'));
      if (raw) return JSON.parse(raw) as PersistedScenarioState;
    } catch {
      // Fallback
    }
    return createInitialState(SCENARIOS.godavari_floods_2026);
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey(scenarioId), JSON.stringify(state));
    } catch {
      // Ignore
    }
    syncLocalOfflineCaches(scenarioId, state.camps, state.allocations);
  }, [scenarioId, state]);

  useEffect(() => {
    if (!newTicketCampId && state.camps.length > 0) {
      setNewTicketCampId(state.camps[0].id);
    }
  }, [state.camps, newTicketCampId]);

  const triggerToast = (msg: string) => setToastMsg(msg);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 4600);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const appendAudit = (
    currentLog: AuditEntry[],
    category: AuditCategory,
    actor: string,
    summary: string
  ): AuditEntry[] => {
    const seq = currentLog.length + 1;
    const prevHash = currentLog.length > 0 ? currentLog[currentLog.length - 1].hash : 'GENESIS';
    const hash = computeIntegrityHash(prevHash, seq, summary);
    return [
      ...currentLog,
      {
        id: `AUD-${seq}`,
        seq,
        timestamp: nowTimestamp(),
        category,
        actor,
        summary,
        hash,
      },
    ];
  };

  // Scenario Switch & Reset
  const handleScenarioChange = (nextId: ScenarioId) => {
    setScenarioId(nextId);
    setSelectedCampId(null);
    setHandoverTargetId(null);
    setSurplusTargetCampId(null);
    setPhotoPreviewRecord(null);
    if (networkMode === 'online') {
      setLastSyncTimestamp(nowTimestamp());
    }
    try {
      const saved = localStorage.getItem(storageKey(nextId));
      if (saved) {
        const parsed = JSON.parse(saved) as PersistedScenarioState;
        setState(parsed);
        setNewTicketCampId(parsed.camps[0]?.id ?? '');
        triggerToast(`Loaded scenario: ${SCENARIOS[nextId].name}`);
        return;
      }
    } catch {
      // ignore
    }
    const fresh = createInitialState(SCENARIOS[nextId]);
    setState(fresh);
    setNewTicketCampId(fresh.camps[0]?.id ?? '');
    triggerToast(`Initialized scenario: ${SCENARIOS[nextId].name}`);
  };

  const handleResetScenario = () => {
    const fresh = createInitialState(SCENARIOS[scenarioId]);
    setState(fresh);
    setSelectedCampId(null);
    setHandoverTargetId(null);
    setSurplusTargetCampId(null);
    setPhotoPreviewRecord(null);
    setNewTicketCampId(fresh.camps[0]?.id ?? '');
    if (networkMode === 'online') {
      setLastSyncTimestamp(nowTimestamp());
    }
    triggerToast(`Reset "${SCENARIOS[scenarioId].name}" to initial baseline.`);
  };

  const jumpToSection = (targetTab: ActiveTab, sectionId?: string) => {
    setActiveTab(targetTab);
    requestAnimationFrame(() => {
      setTimeout(() => {
        if (sectionId) {
          const el = document.getElementById(sectionId);
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            return;
          }
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 40);
    });
  };

  // Combined Offline Queue Counter (Handovers + Photo Proofs + Tickets)
  const offlineQueueStats = useMemo(() => {
    const handovers = state.allocations.filter(
      (a) => a.status === 'Queued Offline — Pending Sync'
    ).length;
    const photos = state.allocations.filter(
      (a) => a.handover?.photoProof?.status === 'Photo Queued Offline'
    ).length;
    const tickets = state.tickets.filter((t) => t.queuedOffline).length;
    return {
      handovers,
      photos,
      tickets,
      total: handovers + photos + tickets,
    };
  }, [state.allocations, state.tickets]);

  const handleToggleNetworkMode = (nextMode: NetworkMode) => {
    setNetworkMode(nextMode);
    if (nextMode === 'online') {
      const hasQueued = offlineQueueStats.total > 0;
      if (hasQueued) {
        setState((prev) => {
          let nextLog = [...prev.auditLog];
          const nextBatches: WarehouseBatch[] = JSON.parse(JSON.stringify(prev.batches));
          const nextCamps: ReliefCamp[] = JSON.parse(JSON.stringify(prev.camps));

          const nextAllocations = prev.allocations.map((item) => {
            const wasQueuedHandover = item.status === 'Queued Offline — Pending Sync';
            const wasQueuedPhoto = item.handover?.photoProof?.status === 'Photo Queued Offline';

            if (!wasQueuedHandover && !wasQueuedPhoto) return item;
            if (!item.handover) return item;

            const { receivedQty, damagedQty, missingQty, distanceMeters, witnessNote, photoProof } =
              item.handover;
            const totalVariance = damagedQty + missingQty;
            const finalStatus: AllocationStatus = wasQueuedHandover
              ? totalVariance > 0
                ? 'Verified — Shortage Flagged'
                : 'Verified — Complete'
              : item.status;

            if (wasQueuedHandover) {
              const cIdx = nextCamps.findIndex((c) => c.id === item.campId);
              if (cIdx >= 0) {
                nextCamps[cIdx].needs[item.resource].delivered += receivedQty;
              }
              if (totalVariance > 0) {
                const bIdx = nextBatches.findIndex((b) => b.id === item.warehouseBatchId);
                if (bIdx >= 0) {
                  nextBatches[bIdx].auditMissing += totalVariance;
                }
              }

              nextLog = appendAudit(
                nextLog,
                'OFFLINE_SYNC',
                'Auto-Sync Engine',
                `Synced offline handover for ${item.batchId} (${item.campName}): Dispatched ${item.approvedQty} = Received ${receivedQty} + Damaged ${damagedQty} + Missing ${missingQty} · Fence ${distanceMeters}m${
                  witnessNote ? ` · Witness: ${witnessNote}` : ''
                }${wasQueuedPhoto ? ' · Geo-tagged unload photo synced' : ''}.`
              );
            } else if (wasQueuedPhoto) {
              nextLog = appendAudit(
                nextLog,
                'OFFLINE_SYNC',
                'Auto-Sync Engine',
                `Synced offline geo-tagged unload photo for ${item.batchId} (${item.campName}).`
              );
            }

            return {
              ...item,
              status: finalStatus,
              handover: {
                ...item.handover,
                synced: true,
                photoProof: photoProof
                  ? { ...photoProof, status: 'Photo Synced' as const }
                  : undefined,
              },
            };
          });

          const nextTickets = prev.tickets.map((t) => {
            if (!t.queuedOffline) return t;
            nextLog = appendAudit(
              nextLog,
              'OFFLINE_SYNC',
              'Auto-Sync Engine',
              `Synced offline ${t.type} ticket ${t.id} from ${t.campName}: "${t.subject}".`
            );
            return { ...t, queuedOffline: false };
          });

          return {
            ...prev,
            batches: nextBatches,
            camps: nextCamps,
            allocations: nextAllocations,
            tickets: nextTickets,
            auditLog: nextLog,
          };
        });
        setLastSyncTimestamp(nowTimestamp());
        triggerToast(
          `Online restored — auto-synced ${offlineQueueStats.handovers} handover(s), ${offlineQueueStats.photos} photo(s), and ${offlineQueueStats.tickets} ticket(s).`
        );
      } else {
        setLastSyncTimestamp(nowTimestamp());
        triggerToast('Network Mode: Online.');
      }
    } else {
      triggerToast(
        'Offline Field Mode active — handovers, geo-tagged photos, and redressal tickets will queue locally.'
      );
    }
  };

  // ============================================================================
  // WAREHOUSE & PRIORITY SCORE ENGINE
  // ============================================================================

  const resourceTotals = useMemo(() => {
    const map: Record<
      ResourceType,
      {
        available: number;
        reserved: number;
        dispatched: number;
        auditMissing: number;
        hasFefoAvailable: boolean;
        batches: WarehouseBatch[];
      }
    > = {
      'Clean Water': { available: 0, reserved: 0, dispatched: 0, auditMissing: 0, hasFefoAvailable: false, batches: [] },
      'Food Kits': { available: 0, reserved: 0, dispatched: 0, auditMissing: 0, hasFefoAvailable: false, batches: [] },
      'Medical Packs': { available: 0, reserved: 0, dispatched: 0, auditMissing: 0, hasFefoAvailable: false, batches: [] },
      'Shelter Tarps': { available: 0, reserved: 0, dispatched: 0, auditMissing: 0, hasFefoAvailable: false, batches: [] },
    };

    for (const b of state.batches) {
      const bucket = map[b.resource];
      bucket.available += b.available;
      bucket.reserved += b.reserved;
      bucket.dispatched += b.dispatched;
      bucket.auditMissing += b.auditMissing;
      if (b.available > 0 && isFefoBatch(b)) bucket.hasFefoAvailable = true;
      bucket.batches.push(b);
    }

    for (const r of RESOURCES) {
      map[r].batches.sort((a, b) => {
        if (a.daysToExpiry === null && b.daysToExpiry === null) return 0;
        if (a.daysToExpiry === null) return 1;
        if (b.daysToExpiry === null) return -1;
        return a.daysToExpiry - b.daysToExpiry;
      });
    }

    return map;
  }, [state.batches]);

  const prioritizedNeeds = useMemo(() => {
    const items: Array<{
      key: string;
      campId: string;
      campName: string;
      severity: SeverityLevel;
      population: number;
      vulnerabilityIndex: number;
      resource: ResourceType;
      requested: number;
      delivered: number;
      pendingLocked: number;
      inTransit: number;
      unmetTotal: number;
      allocatableUnmet: number;
      scoreBreakdown: ScoreBreakdown;
    }> = [];

    for (const camp of state.camps) {
      for (const resource of RESOURCES) {
        const { requested, delivered } = camp.needs[resource];
        const unmetTotal = Math.max(0, requested - delivered);
        if (unmetTotal <= 0) continue;

        const pendingLocked = state.allocations
          .filter(
            (a) =>
              a.campId === camp.id &&
              a.resource === resource &&
              a.status === 'Pending Approval'
          )
          .reduce((sum, a) => sum + a.approvedQty, 0);

        const inTransit = state.allocations
          .filter(
            (a) =>
              a.campId === camp.id &&
              a.resource === resource &&
              (a.status === 'In-Transit' || a.status === 'Queued Offline — Pending Sync')
          )
          .reduce((sum, a) => sum + a.approvedQty, 0);

        const allocatableUnmet = Math.max(0, unmetTotal - pendingLocked - inTransit);
        const hasFefo = resourceTotals[resource].hasFefoAvailable;
        const scoreBreakdown = calculatePriorityScore(
          camp.severity,
          requested,
          unmetTotal,
          camp.vulnerabilityIndex,
          hasFefo
        );

        items.push({
          key: `${camp.id}-${resource}`,
          campId: camp.id,
          campName: camp.name,
          severity: camp.severity,
          population: camp.population,
          vulnerabilityIndex: camp.vulnerabilityIndex,
          resource,
          requested,
          delivered,
          pendingLocked,
          inTransit,
          unmetTotal,
          allocatableUnmet,
          scoreBreakdown,
        });
      }
    }

    return items.sort(
      (a, b) =>
        b.scoreBreakdown.total - a.scoreBreakdown.total || b.population - a.population
    );
  }, [state.camps, state.allocations, resourceTotals]);

  // ============================================================================
  // SMART ALLOCATION PLAN, LOCKS & SURPLUS RE-ROUTING
  // ============================================================================

  const handleGenerateSmartPlan = () => {
    const nextBatches: WarehouseBatch[] = JSON.parse(JSON.stringify(state.batches));
    const getFefoBatches = (res: ResourceType) =>
      nextBatches
        .filter((b) => b.resource === res && b.available > 0)
        .sort((a, b) => {
          if (a.daysToExpiry === null && b.daysToExpiry === null) return 0;
          if (a.daysToExpiry === null) return 1;
          if (b.daysToExpiry === null) return -1;
          return a.daysToExpiry - b.daysToExpiry;
        });

    const newRecommendations: AllocationRecord[] = [];
    let backorderCount = 0;

    for (const need of prioritizedNeeds) {
      if (need.allocatableUnmet <= 0) continue;

      let remainingToCover = need.allocatableUnmet;
      const fefoBatches = getFefoBatches(need.resource);
      if (fefoBatches.length === 0) continue;

      for (const batch of fefoBatches) {
        if (remainingToCover <= 0) break;
        if (batch.available <= 0) continue;

        const take = Math.min(remainingToCover, batch.available);
        batch.available -= take;
        batch.reserved += take;
        remainingToCover -= take;

        const totalUnreservedLeftInCategory = nextBatches
          .filter((b) => b.resource === need.resource)
          .reduce((s, b) => s + b.available, 0);

        const shortfallAfterAllBatches =
          remainingToCover > 0 && totalUnreservedLeftInCategory === 0 ? remainingToCover : 0;

        if (shortfallAfterAllBatches > 0) backorderCount++;

        newRecommendations.push({
          id: `AL-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
          campId: need.campId,
          campName: need.campName,
          resource: need.resource,
          warehouseBatchId: batch.id,
          warehouseBatchCode: batch.batchCode,
          fefoPriority: isFefoBatch(batch),
          coldChain: batch.coldChain,
          recommendedQty: take,
          approvedQty: take,
          backorderShortfall: shortfallAfterAllBatches,
          priorityScore: need.scoreBreakdown.total,
          scoreBreakdown: need.scoreBreakdown,
          status: 'Pending Approval',
          createdAt: nowTimestamp(),
        });
      }
    }

    if (newRecommendations.length === 0) {
      triggerToast('No new allocations generated — unmet needs are locked/in-transit or warehouse unreserved stock is depleted.');
      return;
    }

    const totalUnits = newRecommendations.reduce((s, r) => s + r.recommendedQty, 0);
    setState((prev) => {
      let nextLog = appendAudit(
        prev.auditLog,
        'ALLOCATION',
        'AI Priority Engine',
        `Generated ${newRecommendations.length} FEFO-prioritized allocation lock(s) totaling ${totalUnits.toLocaleString()} units pending human approval.`
      );
      if (backorderCount > 0) {
        nextLog = appendAudit(
          nextLog,
          'BACKORDER',
          'AI Priority Engine',
          `Flagged ${backorderCount} Split-Dispatch Backorder shortfall(s) where camp demand exceeded unreserved warehouse stock.`
        );
      }
      return {
        ...prev,
        batches: nextBatches,
        allocations: [...newRecommendations, ...prev.allocations],
        auditLog: nextLog,
      };
    });

    if (networkMode === 'online') {
      setLastSyncTimestamp(nowTimestamp());
    }
    triggerToast(
      `Generated ${newRecommendations.length} pending lock(s) (${totalUnits.toLocaleString()} units)${
        backorderCount > 0 ? ` · ${backorderCount} Backorder(s) flagged` : ''
      }.`
    );
  };

  const handleAdjustPendingQty = (allocId: string, nextQtyRaw: number) => {
    setState((prev) => {
      const target = prev.allocations.find((a) => a.id === allocId);
      if (!target || target.status !== 'Pending Approval') return prev;

      const batchIdx = prev.batches.findIndex((b) => b.id === target.warehouseBatchId);
      if (batchIdx < 0) return prev;

      const batch = prev.batches[batchIdx];
      const maxAllowed = target.approvedQty + batch.available;
      const clamped = Math.max(1, Math.min(maxAllowed, Math.floor(nextQtyRaw) || 1));
      const delta = clamped - target.approvedQty;
      if (delta === 0) return prev;

      const nextBatches: WarehouseBatch[] = JSON.parse(JSON.stringify(prev.batches));
      nextBatches[batchIdx].available -= delta;
      nextBatches[batchIdx].reserved += delta;

      return {
        ...prev,
        batches: nextBatches,
        allocations: prev.allocations.map((a) =>
          a.id === allocId ? { ...a, approvedQty: clamped } : a
        ),
      };
    });
  };

  const handleReleaseLock = (allocId: string) => {
    setState((prev) => {
      const target = prev.allocations.find((a) => a.id === allocId);
      if (!target || target.status !== 'Pending Approval') return prev;

      const nextBatches: WarehouseBatch[] = JSON.parse(JSON.stringify(prev.batches));
      const bIdx = nextBatches.findIndex((b) => b.id === target.warehouseBatchId);
      if (bIdx >= 0) {
        nextBatches[bIdx].reserved = Math.max(0, nextBatches[bIdx].reserved - target.approvedQty);
        nextBatches[bIdx].available += target.approvedQty;
      }

      return {
        ...prev,
        batches: nextBatches,
        allocations: prev.allocations.map((a) =>
          a.id === allocId ? { ...a, status: 'Released' } : a
        ),
        auditLog: appendAudit(
          prev.auditLog,
          'LOCK_RELEASE',
          'Human Coordinator',
          `Released reservation lock for ${target.approvedQty} ${target.resource} (${target.warehouseBatchCode}) for ${target.campName}.`
        ),
      };
    });
    triggerToast('Reservation lock released back to available warehouse stock.');
  };

  const handleApproveAndDispatch = (allocId: string) => {
    setState((prev) => {
      const target = prev.allocations.find((a) => a.id === allocId);
      if (!target || target.status !== 'Pending Approval') return prev;

      const camp = prev.camps.find((c) => c.id === target.campId);
      const batchNum = prev.nextBatchSeq;
      const batchId = `RLF-${batchNum}`;
      const handoverPin = generatePin6();
      const driver = DRIVER_POOL[batchNum % DRIVER_POOL.length];
      const campLeadId = camp?.leadId ?? 'LEAD-FIELD-01';

      const initialProgress = 35;
      const pos = camp
        ? interpolateLatLng(scenario.hubLat, scenario.hubLng, camp.lat, camp.lng, initialProgress)
        : { lat: scenario.hubLat, lng: scenario.hubLng };

      const nextBatches: WarehouseBatch[] = JSON.parse(JSON.stringify(prev.batches));
      const bIdx = nextBatches.findIndex((b) => b.id === target.warehouseBatchId);
      if (bIdx >= 0) {
        nextBatches[bIdx].reserved = Math.max(0, nextBatches[bIdx].reserved - target.approvedQty);
        nextBatches[bIdx].dispatched += target.approvedQty;
      }

      const updated: AllocationRecord = {
        ...target,
        status: 'In-Transit',
        batchId,
        handoverPin,
        driverId: driver.id,
        driverName: driver.name,
        campLeadId,
        dispatchedAt: nowTimestamp(),
        truckProgress: initialProgress,
        truckLat: pos.lat,
        truckLng: pos.lng,
        wrongPinAttempts: 0,
        pinLocked: false,
        waypoints: [
          {
            lat: scenario.hubLat,
            lng: scenario.hubLng,
            timestamp: nowTimeShort(),
            note: `Departed ${scenario.hubName}`,
          },
          {
            lat: pos.lat,
            lng: pos.lng,
            timestamp: nowTimeShort(),
            note: `En route (${initialProgress}% corridor)`,
          },
        ],
      };

      return {
        ...prev,
        nextBatchSeq: batchNum + 1,
        batches: nextBatches,
        allocations: prev.allocations.map((a) => (a.id === allocId ? updated : a)),
        auditLog: appendAudit(
          prev.auditLog,
          'DISPATCH',
          'Human Coordinator',
          `Approved & dispatched ${target.approvedQty} ${target.resource} (${target.warehouseBatchCode}${target.coldChain ? ' · Cold-Chain 2–8°C' : ''}) to ${target.campName} · Batch ${batchId} · Driver ${driver.id} (${driver.name}).`
        ),
      };
    });
    if (networkMode === 'online') {
      setLastSyncTimestamp(nowTimestamp());
    }
    triggerToast('Approved & Dispatched! Live truck telemetry active and 150m geo-fence cached.');
  };

  // ============================================================================
  // LIVE / SIMULATED TRUCK TRACKING
  // ============================================================================

  const handleTruckProgressChange = (allocId: string, nextPct: number, arrivalSimulation = false) => {
    setState((prev) => {
      const target = prev.allocations.find((a) => a.id === allocId);
      if (!target || target.status !== 'In-Transit') return prev;
      const camp = prev.camps.find((c) => c.id === target.campId);
      if (!camp) return prev;

      const clampedPct = Math.max(0, Math.min(100, Math.round(nextPct)));
      const pos = interpolateLatLng(scenario.hubLat, scenario.hubLng, camp.lat, camp.lng, clampedPct);
      const dist = haversineDistanceMeters(camp.lat, camp.lng, pos.lat, pos.lng);
      const inside = dist <= GEOFENCE_RADIUS_METERS;

      const prevWaypoints = target.waypoints ?? [];
      const newWaypoint: GPSWaypoint = {
        lat: pos.lat,
        lng: pos.lng,
        timestamp: nowTimeShort(),
        note: arrivalSimulation
          ? `Arrived inside 150m geo-fence (${dist}m from camp)`
          : `GPS ping (${clampedPct}% · ${dist.toLocaleString()}m from camp)`,
      };

      const nextLog = arrivalSimulation
        ? appendAudit(
            prev.auditLog,
            'TRUCK_TRACKING',
            target.driverId ?? 'Driver',
            `Truck ${target.batchId} (${target.driverName}) arrived at ${camp.name} perimeter · GPS ${pos.lat}, ${pos.lng} · ${dist}m from camp (${inside ? 'INSIDE 150m Fence' : 'Outside Fence'}).`
          )
        : prev.auditLog;

      return {
        ...prev,
        allocations: prev.allocations.map((a) =>
          a.id === allocId
            ? {
                ...a,
                truckProgress: clampedPct,
                truckLat: pos.lat,
                truckLng: pos.lng,
                waypoints: [...prevWaypoints.slice(-5), newWaypoint],
              }
            : a
        ),
        auditLog: nextLog,
      };
    });

    if (arrivalSimulation) {
      triggerToast('Truck arrived inside 150m camp geo-fence — ready for offline Proof-of-Handover.');
    }
  };

  // ============================================================================
  // FIELD MESSAGE PARSER (REGISTER NEW OR UPDATE EXISTING CAMP)
  // ============================================================================

  const matchingExistingCamp = useMemo(() => {
    if (!parsedPreview) return null;
    const targetLower = parsedPreview.location.toLowerCase();
    return (
      state.camps.find(
        (c) =>
          c.name.toLowerCase().includes(targetLower) ||
          targetLower.includes(c.name.toLowerCase().split(' ')[0])
      ) ?? null
    );
  }, [parsedPreview, state.camps]);

  const handleParseMessage = (textToParse?: string) => {
    const src = textToParse ?? fieldMessageInput;
    if (!src.trim()) return;
    setParsedPreview(parseFieldMessage(src));
  };

  const handleApplyParsedCamp = () => {
    if (!parsedPreview) return;

    if (matchingExistingCamp) {
      // Update existing camp with additive needs & elevated severity if worse
      setState((prev) => {
        const nextCamps = prev.camps.map((c) => {
          if (c.id !== matchingExistingCamp.id) return c;
          const nextNeeds: Record<ResourceType, CampNeed> = { ...c.needs };
          for (const r of RESOURCES) {
            nextNeeds[r] = {
              requested: c.needs[r].requested + parsedPreview.needs[r].requested,
              delivered: c.needs[r].delivered,
            };
          }
          const rank: Record<SeverityLevel, number> = { Critical: 3, High: 2, Moderate: 1 };
          const nextSeverity =
            rank[parsedPreview.severity] > rank[c.severity] ? parsedPreview.severity : c.severity;
          return {
            ...c,
            population: c.population + parsedPreview.headcount,
            severity: nextSeverity,
            needs: nextNeeds,
          };
        });

        return {
          ...prev,
          camps: nextCamps,
          auditLog: appendAudit(
            prev.auditLog,
            'INTAKE_PARSER',
            'AI Intake Parser',
            `Updated existing camp "${matchingExistingCamp.name}" from field message: +${parsedPreview.headcount} people · Added needs (${parsedPreview.detectedItems.join(', ')}).`
          ),
        };
      });
      triggerToast(`Updated "${matchingExistingCamp.name}" with additional headcount and needs.`);
      setActiveTab('overview');
      return;
    }

    const offsetLat = (Math.random() - 0.5) * 0.28;
    const offsetLng = (Math.random() - 0.5) * 0.28;
    const newCamp: ReliefCamp = {
      id: `CMP-${Math.floor(400 + Math.random() * 500)}`,
      name: parsedPreview.location,
      sector: 'Field SMS Intake · Pending Verification',
      lat: Number((scenario.hubLat + offsetLat).toFixed(4)),
      lng: Number((scenario.hubLng + offsetLng).toFixed(4)),
      population: parsedPreview.headcount,
      vulnerabilityIndex: parsedPreview.vulnerabilityIndex,
      severity: parsedPreview.severity,
      leadId: `LEAD-${parsedPreview.location.split(' ')[0]}`,
      sourceTag: 'SMS/Voice Parser',
      needs: parsedPreview.needs,
    };

    setState((prev) => ({
      ...prev,
      camps: [newCamp, ...prev.camps],
      auditLog: appendAudit(
        prev.auditLog,
        'INTAKE_PARSER',
        'AI Intake Parser',
        `Parsed field SMS into new camp "${newCamp.name}" (${newCamp.id}) · Pop ${newCamp.population} · Severity ${newCamp.severity} · Needs: ${parsedPreview.detectedItems.join(', ')}.`
      ),
    }));

    triggerToast(`Registered "${newCamp.name}" from field message & cached 150m geo-fence.`);
    setActiveTab('overview');
  };

  // ============================================================================
  // REDRESSAL DESK HANDLERS (COMPLAINTS, QUERIES, FEEDBACK)
  // ============================================================================

  const handleCreateTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTicketSubject.trim() || !newTicketDesc.trim()) return;
    const camp = state.camps.find((c) => c.id === newTicketCampId);
    const isOffline = networkMode === 'offline';

    const ticket: RedressalTicket = {
      id: `TKT-${Math.floor(300 + Math.random() * 699)}`,
      type: newTicketType,
      status: newTicketType === 'Complaint' ? 'Escalated' : 'Open',
      campId: camp?.id ?? 'HUB',
      campName: camp?.name ?? scenario.hubName,
      submittedBy: newTicketActor.trim() || 'Field Volunteer',
      subject: newTicketSubject.trim(),
      description: newTicketDesc.trim(),
      createdAt: nowTimestamp(),
      queuedOffline: isOffline,
    };

    setState((prev) => ({
      ...prev,
      tickets: [ticket, ...prev.tickets],
      auditLog: appendAudit(
        prev.auditLog,
        'TICKET',
        ticket.submittedBy,
        `${isOffline ? '[QUEUED OFFLINE] ' : ''}Submitted ${ticket.type} (${ticket.id}) for ${ticket.campName}: "${ticket.subject}".`
      ),
    }));

    setNewTicketSubject('');
    setNewTicketDesc('');
    triggerToast(
      isOffline
        ? `${ticket.type} ${ticket.id} saved to offline queue.`
        : `Submitted ${ticket.type} ${ticket.id}.`
    );
  };

  const handleUpdateTicketStatus = (ticketId: string, nextStatus: TicketStatus) => {
    setState((prev) => {
      const target = prev.tickets.find((t) => t.id === ticketId);
      if (!target) return prev;
      const note = resolutionDrafts[ticketId]?.trim();
      return {
        ...prev,
        tickets: prev.tickets.map((t) =>
          t.id === ticketId
            ? {
                ...t,
                status: nextStatus,
                resolutionNote:
                  nextStatus === 'Resolved'
                    ? note || t.resolutionNote || 'Resolved by Coordinator'
                    : t.resolutionNote,
              }
            : t
        ),
        auditLog: appendAudit(
          prev.auditLog,
          'TICKET',
          'Human Coordinator',
          `Marked ${target.type} ${target.id} (${target.campName}) as ${nextStatus}${
            note && nextStatus === 'Resolved' ? ` · Resolution: ${note}` : ''
          }.`
        ),
      };
    });
    triggerToast(`Updated ticket ${ticketId} to ${nextStatus}.`);
  };

  // ============================================================================
  // DERIVED METRICS & LISTS
  // ============================================================================

  const totals = useMemo(() => {
    let available = 0;
    let reserved = 0;
    let dispatched = 0;
    let auditMissing = 0;
    let fefoUnits = 0;
    let coldChainAvail = 0;

    for (const b of state.batches) {
      available += b.available;
      reserved += b.reserved;
      dispatched += b.dispatched;
      auditMissing += b.auditMissing;
      if (b.available > 0 && isFefoBatch(b)) fefoUnits += b.available;
      if (b.available > 0 && b.coldChain) coldChainAvail += b.available;
    }

    let totalRequested = 0;
    let totalDelivered = 0;
    let totalPop = 0;
    for (const c of state.camps) {
      totalPop += c.population;
      for (const r of RESOURCES) {
        totalRequested += c.needs[r].requested;
        totalDelivered += c.needs[r].delivered;
      }
    }

    const pendingCount = state.allocations.filter((a) => a.status === 'Pending Approval').length;
    const inTransitCount = state.allocations.filter((a) => a.status === 'In-Transit').length;
    const shortageCount = state.allocations.filter(
      (a) => a.status === 'Verified — Shortage Flagged'
    ).length;
    const backorderUnits = state.allocations
      .filter((a) => a.status !== 'Released')
      .reduce((s, a) => s + a.backorderShortfall, 0);
    const openTickets = state.tickets.filter((t) => t.status !== 'Resolved').length;

    return {
      available,
      reserved,
      dispatched,
      auditMissing,
      fefoUnits,
      coldChainAvail,
      totalRequested,
      totalDelivered,
      totalPop,
      pendingCount,
      inTransitCount,
      shortageCount,
      backorderUnits,
      openTickets,
    };
  }, [state.batches, state.camps, state.allocations, state.tickets]);

  const pendingAllocations = useMemo(
    () => state.allocations.filter((a) => a.status === 'Pending Approval'),
    [state.allocations]
  );

  const inTransitDispatches = useMemo(
    () => state.allocations.filter((a) => a.status === 'In-Transit'),
    [state.allocations]
  );

  const trackedShipments = useMemo(
    () =>
      state.allocations.filter(
        (a) =>
          a.status === 'In-Transit' ||
          a.status === 'Queued Offline — Pending Sync' ||
          a.status === 'Verified — Shortage Flagged' ||
          a.status === 'Verified — Complete'
      ),
    [state.allocations]
  );

  const filteredCamps = useMemo(() => {
    return state.camps.filter((c) => {
      const matchesSearch =
        !campSearch.trim() ||
        c.name.toLowerCase().includes(campSearch.toLowerCase()) ||
        c.id.toLowerCase().includes(campSearch.toLowerCase()) ||
        c.sector.toLowerCase().includes(campSearch.toLowerCase());
      const matchesSev = severityFilter === 'All' || c.severity === severityFilter;
      return matchesSearch && matchesSev;
    });
  }, [state.camps, campSearch, severityFilter]);

  const filteredTickets = useMemo(() => {
    if (ticketFilter === 'All') return state.tickets;
    return state.tickets.filter((t) => t.status === ticketFilter);
  }, [state.tickets, ticketFilter]);

  const filteredAudit = useMemo(() => {
    const base =
      auditFilter === 'ALL'
        ? state.auditLog
        : state.auditLog.filter((e) => e.category === auditFilter);
    return [...base].reverse();
  }, [state.auditLog, auditFilter]);

  // ============================================================================
  // MULTILINGUAL FIELD SITUATION BRIEF (EN / TE / HI / ES)
  // ============================================================================

  const situationBrief = useMemo(() => {
    const criticalCamps = state.camps.filter((c) => c.severity === 'Critical');
    const unmetTotal = Math.max(0, totals.totalRequested - totals.totalDelivered);
    const coveragePct =
      totals.totalRequested > 0
        ? Math.round((totals.totalDelivered / totals.totalRequested) * 100)
        : 100;

    if (briefLang === 'te') {
      return [
        `రిలీఫ్‌సింక్ AI ఫీల్డ్ SITREP — ${scenario.name}`,
        `కేంద్ర హబ్: ${scenario.hubName} | నెట్‌వర్క్: ${networkMode === 'online' ? 'ఆన్‌లైన్' : 'ఆఫ్‌లైన్ ఫీల్డ్ మోడ్'}`,
        `నమోదిత శిబిరాలు: ${state.camps.length} (అత్యవసర/క్రిటికల్: ${criticalCamps.length}) | జనాభా: ${totals.totalPop.toLocaleString()}`,
        `సరఫరా కవరేజ్: ${coveragePct}% (${totals.totalDelivered.toLocaleString()} / ${totals.totalRequested.toLocaleString()} యూనిట్లు అందజేయబడ్డాయి; మిగిలిన అవసరం: ${unmetTotal.toLocaleString()})`,
        `గిడ్డంగి & FEFO/కోల్డ్-చైన్: అందుబాటులో ${totals.available.toLocaleString()} (FEFO: ${totals.fefoUnits.toLocaleString()}, కోల్డ్-చైన్: ${totals.coldChainAvail.toLocaleString()}) | రవాణాలో ట్రక్కులు: ${totals.inTransitCount}`,
        `ఆడిట్ & ఫిర్యాదులు: ఆఫ్‌లైన్ క్యూ ${offlineQueueStats.total} | మిస్సింగ్/ఆడిట్ బకెట్: ${totals.auditMissing} | ఓపెన్ టికెట్లు: ${totals.openTickets}`,
        `తక్షణ చర్య: ${criticalCamps.map((c) => c.name).join(', ') || 'అన్ని శిబిరాలు'} వద్ద 150m జియో-ఫెన్స్, ఫోటో ప్రూఫ్ మరియు బ్లైండ్ కౌంట్ PIN హ్యాండ్‌ఓవర్‌ను పూర్తి చేయండి.`,
      ].join('\n');
    }

    if (briefLang === 'hi') {
      return [
        `रिलीफसिंक AI फील्ड SITREP — ${scenario.name}`,
        `केंद्रीय हब: ${scenario.hubName} | नेटवर्क: ${networkMode === 'online' ? 'ऑनलाइन' : 'ऑफलाइन फील्ड मोड'}`,
        `पंजीकृत शिविर: ${state.camps.length} (अति गंभीर: ${criticalCamps.length}) | प्रभावित जनसंख्या: ${totals.totalPop.toLocaleString()}`,
        `आपूर्ति कवरेज: ${coveragePct}% (${totals.totalDelivered.toLocaleString()} / ${totals.totalRequested.toLocaleString()} इकाइयाँ वितरित; शेष मांग: ${unmetTotal.toLocaleString()})`,
        `गोदाम FEFO व कोल्ड-चेन: उपलब्ध ${totals.available.toLocaleString()} (FEFO: ${totals.fefoUnits.toLocaleString()}, कोल्ड-चेन: ${totals.coldChainAvail.toLocaleString()}) | मार्ग में ट्रक: ${totals.inTransitCount}`,
        `एंटी-लीकेज व शिकायतें: ऑफलाइन कतार ${offlineQueueStats.total} | लापता/ऑडिट बकेट: ${totals.auditMissing} | लंबित टिकट: ${totals.openTickets}`,
        `निर्देश: ${criticalCamps.map((c) => c.name).join(', ') || 'सभी शिविर'} पर 150m जियो-फेंस, फोटो प्रूफ और ब्लाइंड काउंट सत्यापन सुनिश्चित करें।`,
      ].join('\n');
    }

    if (briefLang === 'es') {
      return [
        `INFORME SITREP RELIEFSYNC AI — ${scenario.name}`,
        `Centro Logístico: ${scenario.hubName} | Red: ${networkMode === 'online' ? 'En Línea' : 'Modo Campo Sin Conexión'}`,
        `Campamentos Activos: ${state.camps.length} (Críticos: ${criticalCamps.length}) | Población: ${totals.totalPop.toLocaleString()}`,
        `Cobertura: ${coveragePct}% (${totals.totalDelivered.toLocaleString()} / ${totals.totalRequested.toLocaleString()} unidades entregadas; déficit: ${unmetTotal.toLocaleString()})`,
        `Inventario FEFO y Cadena de Frío: ${totals.available.toLocaleString()} disponibles (FEFO: ${totals.fefoUnits.toLocaleString()}, Frío: ${totals.coldChainAvail.toLocaleString()}) | Camiones: ${totals.inTransitCount}`,
        `Auditoría y Quejas: ${offlineQueueStats.total} en cola offline | ${totals.auditMissing} unidades faltantes | ${totals.openTickets} tickets activos`,
        `Directiva: Priorizar entrega con geocerca de 150m, prueba fotográfica y conteo ciego en ${criticalCamps.map((c) => c.name).join(', ') || 'campamentos activos'}.`,
      ].join('\n');
    }

    return [
      `RELIEFSYNC AI FIELD SITREP — ${scenario.name.toUpperCase()}`,
      `Logistics Hub: ${scenario.hubName} | Network: ${networkMode === 'online' ? 'Online Connected' : 'Offline Field Mode'}`,
      `Registered Camps: ${state.camps.length} (${criticalCamps.length} Critical) | Affected Population: ${totals.totalPop.toLocaleString()}`,
      `Demand Coverage: ${coveragePct}% (${totals.totalDelivered.toLocaleString()} of ${totals.totalRequested.toLocaleString()} units delivered; ${unmetTotal.toLocaleString()} unmet)`,
      `Warehouse FEFO & Cold-Chain: ${totals.available.toLocaleString()} unreserved (${totals.fefoUnits.toLocaleString()} near-expiry FEFO, ${totals.coldChainAvail.toLocaleString()} Cold-Chain 2–8°C) | ${totals.inTransitCount} trucks in-transit`,
      `Anti-Leakage & Redressal: ${offlineQueueStats.total} queued offline | ${totals.auditMissing} missing/damaged units in audit bucket | ${totals.openTickets} open tickets`,
      `Coordinator Directive: Prioritize ${criticalCamps.map((c) => c.name).join(', ') || 'registered camps'} via human-approved FEFO locks and enforce 150m geo-fenced photo-backed blind-count handover.`,
    ].join('\n');
  }, [briefLang, scenario, networkMode, state.camps, totals, offlineQueueStats.total]);

  const handleCopyBrief = () => {
    navigator.clipboard?.writeText(situationBrief).catch(() => {});
    setCopiedBrief(true);
    setTimeout(() => setCopiedBrief(false), 2000);
  };

  const handoverAllocation = useMemo(
    () => state.allocations.find((a) => a.id === handoverTargetId) ?? null,
    [state.allocations, handoverTargetId]
  );

  const surplusTargetCamp = useMemo(
    () => state.camps.find((c) => c.id === surplusTargetCampId) ?? null,
    [state.camps, surplusTargetCampId]
  );

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* 1. PERSISTENT GOVERNANCE BANNER */}
      <div className="bg-amber-950/90 border-b border-amber-500/40 px-4 py-2 text-center">
        <p className="text-xs font-semibold tracking-wide text-amber-200 flex items-center justify-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          <span>SIMULATION MODE — HUMAN COORDINATOR APPROVAL REQUIRED (NO LIVE EMERGENCY CLAIMS)</span>
        </p>
      </div>

      {/* 2. TOP COMMAND HEADER */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 lg:px-6 py-3">
        <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400">
                <Crosshair className="w-4 h-4" />
              </div>
              <span className="font-display text-lg font-bold tracking-tight text-white">
                ReliefSync AI
              </span>
            </div>

            <div className="h-5 w-px bg-slate-800 hidden sm:block" />

            <div className="flex items-center gap-2">
              <label htmlFor="scenario-select" className="text-xs text-slate-400 whitespace-nowrap">
                Scenario
              </label>
              <select
                id="scenario-select"
                value={scenarioId}
                onChange={(e) => handleScenarioChange(e.target.value as ScenarioId)}
                className="bg-slate-950 border border-slate-700 text-slate-100 text-xs font-medium rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {Object.values(SCENARIOS).map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    {sc.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleResetScenario}
                title="Reset current scenario"
                className="p-2 rounded-lg border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-100 hover:border-slate-700 transition-colors shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {/* Network Mode Toggle with Unified Offline Queue Badge */}
            <div
              role="group"
              aria-label="Network Mode Toggle"
              className="flex items-center p-1 bg-slate-950 border border-slate-800 rounded-lg"
            >
              <button
                type="button"
                onClick={() => handleToggleNetworkMode('online')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  networkMode === 'online'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <Wifi className="w-3.5 h-3.5" />
                <span>Online</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleNetworkMode('offline')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  networkMode === 'offline'
                    ? 'bg-orange-500/20 text-orange-300 border border-orange-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                <WifiOff className="w-3.5 h-3.5" />
                <span>Offline Field Mode</span>
                <span
                  title={`${offlineQueueStats.handovers} handovers, ${offlineQueueStats.photos} photos, ${offlineQueueStats.tickets} tickets queued`}
                  className={`ml-1 font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded font-bold ${
                    offlineQueueStats.total > 0
                      ? 'bg-orange-500 text-slate-950'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {offlineQueueStats.total} queued
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleGenerateSmartPlan}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Generate Smart Allocation Plan</span>
            </button>
          </div>
        </div>
      </header>

      {/* TOAST FEEDBACK */}
      {toastMsg && (
        <div className="bg-slate-900 border-b border-sky-500/30 px-4 py-2">
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-4 text-xs text-sky-200">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
              <span>{toastMsg}</span>
            </div>
            <button type="button" onClick={() => setToastMsg(null)} className="text-slate-400 hover:text-slate-200">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* OFFLINE QUEUE BANNER */}
      {networkMode === 'offline' && (
        <div className="bg-orange-950/50 border-b border-orange-500/30 px-4 py-2">
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-orange-200">
            <div className="flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-orange-400 shrink-0" />
              <span>
                Offline Field Mode Active — 150m geo-fences, 6-digit PINs, photo proofs, and redressal tickets are queued locally ({offlineQueueStats.handovers} handover · {offlineQueueStats.photos} photo · {offlineQueueStats.tickets} ticket).
              </span>
            </div>
            {offlineQueueStats.total > 0 && (
              <button
                type="button"
                onClick={() => handleToggleNetworkMode('online')}
                className="px-3 py-1 rounded bg-orange-500 text-slate-950 font-semibold hover:bg-orange-400 transition-colors whitespace-nowrap cursor-pointer"
              >
                Reconnect & Auto-Sync ({offlineQueueStats.total})
              </button>
            )}
          </div>
        </div>
      )}

      {/* 3. WORKSPACE NAVIGATION BAR */}
      <div className="border-b border-slate-800 bg-slate-950">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 flex flex-wrap items-center justify-between gap-4 py-2.5">
          <nav className="flex items-center gap-1 p-1 bg-slate-900 border border-slate-800 rounded-lg overflow-x-auto">
            {(
              [
                { id: 'overview', label: 'Command & Live Tracking', icon: Crosshair },
                { id: 'intake', label: 'Smart Intake & Camps', icon: MessageSquarePlus },
                { id: 'redressal', label: `Redressal Desk (${totals.openTickets} open)`, icon: MessageSquareWarning },
                { id: 'analytics', label: 'Analytics & SITREP', icon: BarChart3 },
                { id: 'audit', label: `Immutable Audit Log (${state.auditLog.length})`, icon: History },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === tab.id ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowAddStockModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Package className="w-3.5 h-3.5 text-sky-400" />
              <span>Add FEFO / Cold-Chain Batch</span>
            </button>
            <button
              type="button"
              onClick={() => setShowRegisterCampModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 text-amber-400" />
              <span>Register Camp</span>
            </button>
          </div>
        </div>
      </div>

      {/* 4. MAIN VIEWPORT */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
        {/* TOP KPI SUMMARY STRIP */}
        <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-400">Affected Population</p>
            <p className="mt-1 text-2xl font-display font-bold tabular-nums text-white">
              {totals.totalPop.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {state.camps.length} camps · {state.camps.filter((c) => c.severity === 'Critical').length} critical
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-400">Available Unreserved</p>
            <p className="mt-1 text-2xl font-display font-bold tabular-nums text-emerald-400">
              {totals.available.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-amber-300 tabular-nums">
              {totals.fefoUnits.toLocaleString()} FEFO · {totals.coldChainAvail.toLocaleString()} Cold-Chain
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-400">Reserved Lock (Pending)</p>
            <p className="mt-1 text-2xl font-display font-bold tabular-nums text-amber-400">
              {totals.reserved.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {totals.pendingCount} approval(s) · {totals.backorderUnits} backorder
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
            <p className="text-xs text-slate-400">Live Trucks In-Transit</p>
            <p className="mt-1 text-2xl font-display font-bold tabular-nums text-sky-400">
              {totals.inTransitCount}
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {totals.dispatched.toLocaleString()} units dispatched
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 col-span-2 lg:col-span-1">
            <p className="text-xs text-slate-400">Audit & Redressal</p>
            <p
              className={`mt-1 text-2xl font-display font-bold tabular-nums ${
                totals.auditMissing > 0 ? 'text-rose-400' : 'text-slate-200'
              }`}
            >
              {totals.auditMissing.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-400 tabular-nums">
              {totals.shortageCount} shortage(s) · {totals.openTickets} open ticket(s)
            </p>
          </div>
        </section>

        {/* ================================================================ */}
        {/* TAB 1: COMMAND & LIVE TRACKING OVERVIEW                          */}
        {/* ================================================================ */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* ROW 1: LIVE TRUCK TRACKING TACTICAL MAP + FEFO & COLD-CHAIN WAREHOUSE */}
            <div id="section-map-fleet" className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch scroll-mt-20">
              <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                    <div>
                      <h2 className="font-display text-base font-semibold text-white">
                        Tactical Supply Route & 150m Geo-Fence Map
                      </h2>
                      <p className="text-xs text-slate-400">
                        {scenario.hubName} · {scenario.regionLabel}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                        Critical
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                        High
                      </span>
                      <span className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" />
                        Moderate
                      </span>
                    </div>
                  </div>

                  <TacticalSvgMap
                    scenario={scenario}
                    camps={state.camps}
                    allocations={state.allocations}
                    selectedCampId={selectedCampId}
                    onSelectCamp={setSelectedCampId}
                  />

                  {selectedCampId && (
                    <SelectedCampQuickBar
                      camp={state.camps.find((c) => c.id === selectedCampId) ?? null}
                      onClose={() => setSelectedCampId(null)}
                    />
                  )}
                </div>

                {/* Live / Simulated Truck Telemetry Strip */}
                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                      <Radio className="w-3.5 h-3.5 text-sky-400" />
                      <span>Live / Simulated Truck Movement ({inTransitDispatches.length} Active)</span>
                    </span>
                    <span className="text-[11px] text-slate-500">
                      Offline GPS waypoints logged automatically
                    </span>
                  </div>

                  {inTransitDispatches.length === 0 ? (
                    <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-400">
                      No trucks currently in-transit. Approve a pending recommendation below to dispatch a truck.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {inTransitDispatches.map((truck) => {
                        const camp = state.camps.find((c) => c.id === truck.campId);
                        const progress = truck.truckProgress ?? 50;
                        const tLat = truck.truckLat ?? scenario.hubLat;
                        const tLng = truck.truckLng ?? scenario.hubLng;
                        const distToCamp = camp
                          ? haversineDistanceMeters(camp.lat, camp.lng, tLat, tLng)
                          : 0;
                        const insideFence = distToCamp <= GEOFENCE_RADIUS_METERS;
                        const latestWp = truck.waypoints?.[truck.waypoints.length - 1];

                        return (
                          <div
                            key={truck.id}
                            className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <Truck className="w-3.5 h-3.5 text-sky-400" />
                                <span className="font-mono font-semibold text-sky-300">
                                  {truck.batchId}
                                </span>
                                <span className="text-slate-300 font-medium">
                                  {truck.driverName} ({truck.driverId})
                                </span>
                                <span className="text-slate-500">→ {truck.campName}</span>
                              </div>
                              <span
                                className={`font-mono text-[11px] font-semibold px-2 py-0.5 rounded border ${
                                  insideFence
                                    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                                    : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                                }`}
                              >
                                {insideFence
                                  ? `INSIDE 150m FENCE (${distToCamp}m)`
                                  : `${(distToCamp / 1000).toFixed(2)} km out`}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                              <div className="flex-1 min-w-[160px] flex items-center gap-2">
                                <input
                                  type="range"
                                  min={0}
                                  max={100}
                                  value={progress}
                                  onChange={(e) =>
                                    handleTruckProgressChange(truck.id, Number(e.target.value), false)
                                  }
                                  aria-label={`Route progress for ${truck.batchId}`}
                                  className="w-full accent-sky-400 cursor-pointer"
                                />
                                <span className="font-mono tabular-nums text-[11px] text-slate-300 w-10 text-right">
                                  {progress}%
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={() => handleTruckProgressChange(truck.id, 100, true)}
                                className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium whitespace-nowrap cursor-pointer"
                              >
                                Simulate Arrival at Camp
                              </button>

                              <button
                                type="button"
                                onClick={() => setHandoverTargetId(truck.id)}
                                className="px-2.5 py-1 rounded bg-sky-500 hover:bg-sky-400 text-slate-950 text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                              >
                                Verify Handover (Offline GPS + PIN + Photo)
                              </button>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500">
                              <span>
                                GPS: {tLat.toFixed(4)}, {tLng.toFixed(4)}
                              </span>
                              {latestWp && (
                                <span>
                                  Waypoint [{latestWp.timestamp}]: {latestWp.note}
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Central Warehouse Inventory (FEFO & Cold-Chain) */}
              <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <div>
                      <h2 className="font-display text-base font-semibold text-white">
                        Central Warehouse (FEFO & Cold-Chain)
                      </h2>
                      <p className="text-xs text-slate-400">
                        Expiry-first dispatch & temperature-sensitive batch tracking
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddStockModal(true)}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      + Add Batch
                    </button>
                  </div>

                  <div className="space-y-3">
                    {RESOURCES.map((res) => {
                      const rt = resourceTotals[res];
                      return (
                        <div
                          key={res}
                          className="p-3.5 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
                              <span className="text-sky-400">
                                <ResourceIcon resource={res} />
                              </span>
                              <span>{res}</span>
                              <span className="text-xs text-slate-500">· {RESOURCE_UNIT[res]}</span>
                            </div>
                            <div className="font-mono text-xs tabular-nums">
                              <span className="text-emerald-400 font-semibold">
                                {rt.available.toLocaleString()} avail
                              </span>
                              <span className="text-slate-600 mx-1.5">|</span>
                              <span className="text-amber-300">
                                {rt.reserved.toLocaleString()} locked
                              </span>
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            {rt.batches.map((b) => {
                              const fefo = isFefoBatch(b);
                              return (
                                <div
                                  key={b.id}
                                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-900 border border-slate-800/80 text-[11px]"
                                >
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-slate-200 font-medium">
                                      {b.batchCode}
                                    </span>
                                    <span
                                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono ${
                                        fefo
                                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                          : 'bg-slate-800 text-slate-400'
                                      }`}
                                    >
                                      <Clock className="w-2.5 h-2.5" />
                                      {fefo ? `FEFO · ${b.expiryLabel}` : b.expiryLabel}
                                    </span>
                                    {b.coldChain && (
                                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                        <Snowflake className="w-2.5 h-2.5" />
                                        Cold-Chain 2–8°C
                                      </span>
                                    )}
                                  </div>
                                  <div className="font-mono tabular-nums text-slate-400">
                                    Avail <strong className="text-slate-100">{b.available}</strong> · Res {b.reserved} · Disp {b.dispatched}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* ROW 2: HUMAN-IN-THE-LOOP APPROVAL QUEUE */}
            <section id="section-inventory-ai" className="bg-slate-900 border border-slate-800 rounded-xl p-5 scroll-mt-20">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Human Coordinator Approval & Split-Dispatch Queue
                  </h2>
                  <p className="text-xs text-slate-400">
                    Reservations lock FEFO stock immediately to prevent double-allocation. Partial stock auto-flags Backorders.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateSmartPlan}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-300 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate Smart Allocation Plan</span>
                </button>
              </div>

              {pendingAllocations.length === 0 ? (
                <div className="border border-dashed border-slate-800 rounded-lg p-6 text-center">
                  <p className="text-sm text-slate-300 font-medium">
                    No pending allocation locks awaiting approval
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Click &ldquo;Generate Smart Allocation Plan&rdquo; to allocate FEFO/Cold-Chain batches and flag backorders.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-xs text-slate-400">
                        <th className="py-2.5 pr-4 font-medium">Priority</th>
                        <th className="py-2.5 pr-4 font-medium">Camp & Resource</th>
                        <th className="py-2.5 pr-4 font-medium">FEFO / Cold-Chain Batch</th>
                        <th className="py-2.5 pr-4 font-medium">Locked Qty (Editable)</th>
                        <th className="py-2.5 pr-4 font-medium">Backorder Flag</th>
                        <th className="py-2.5 text-right font-medium">Human Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/80 text-xs">
                      {pendingAllocations.map((item) => {
                        const batch = state.batches.find((b) => b.id === item.warehouseBatchId);
                        const maxQty = item.approvedQty + (batch?.available ?? 0);
                        return (
                          <tr key={item.id} className="hover:bg-slate-800/30 transition-colors">
                            <td className="py-3 pr-4 font-mono tabular-nums">
                              <span className="inline-flex items-center px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-bold">
                                {item.priorityScore} / 100
                              </span>
                            </td>
                            <td className="py-3 pr-4">
                              <div className="font-medium text-slate-100">{item.campName}</div>
                              <div className="text-slate-400">
                                {item.resource} · Rec: <span className="font-mono tabular-nums">{item.recommendedQty}</span>
                              </div>
                            </td>
                            <td className="py-3 pr-4">
                              <div className="flex flex-wrap items-center gap-1.5 font-mono">
                                <span className="text-slate-200">{item.warehouseBatchCode}</span>
                                {item.fefoPriority && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px]">
                                    FEFO
                                  </span>
                                )}
                                {item.coldChain && (
                                  <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 text-[10px]">
                                    Cold-Chain
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                                Sev {item.scoreBreakdown.severityWeight} + Unmet {item.scoreBreakdown.unmetRatioScore} + Vuln {item.scoreBreakdown.vulnerabilityScore} + FEFO {item.scoreBreakdown.fefoUrgencyScore}
                              </div>
                            </td>
                            <td className="py-3 pr-4">
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min={1}
                                  max={maxQty}
                                  value={item.approvedQty}
                                  onChange={(e) =>
                                    handleAdjustPendingQty(item.id, Number(e.target.value))
                                  }
                                  className="w-24 bg-slate-950 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-xs tabular-nums text-white"
                                />
                                <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                                  max {maxQty}
                                </span>
                              </div>
                            </td>
                            <td className="py-3 pr-4">
                              {item.backorderShortfall > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-500/30 font-mono text-[11px] whitespace-nowrap">
                                  Backorder: {item.backorderShortfall} short
                                </span>
                              ) : (
                                <span className="text-slate-500 font-mono text-[11px]">
                                  Full Coverage
                                </span>
                              )}
                            </td>
                            <td className="py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleReleaseLock(item.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-300 font-medium whitespace-nowrap cursor-pointer"
                                >
                                  <Unlock className="w-3 h-3" />
                                  <span>Release Lock</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApproveAndDispatch(item.id)}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold whitespace-nowrap cursor-pointer"
                                >
                                  <Truck className="w-3.5 h-3.5" />
                                  <span>Approve & Dispatch</span>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* ROW 3: DISPATCH MANIFEST & OFFLINE PROOF-OF-HANDOVER + PHOTO PROOF */}
            <section id="section-handover-queue" className="bg-slate-900 border border-slate-800 rounded-xl p-5 scroll-mt-20">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Dispatches & Anti-Leakage Proof-of-Handover
                  </h2>
                  <p className="text-xs text-slate-400">
                    Enforces Dual-Custody Role Separation, 150m Geo-Fence, 3-strike PIN Lockout, Blind Count Keypad, and Geo-Tagged Photo Proof.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {trackedShipments.length} shipment(s)
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs text-slate-400">
                      <th className="py-2.5 pr-4 font-medium">Dispatch ID</th>
                      <th className="py-2.5 pr-4 font-medium">Camp & Resource</th>
                      <th className="py-2.5 pr-4 font-medium">Driver / Lead</th>
                      <th className="py-2.5 pr-4 font-medium">Coordinator Manifest</th>
                      <th className="py-2.5 pr-4 font-medium">Handover & Photo Status</th>
                      <th className="py-2.5 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {trackedShipments.map((d) => (
                      <tr key={d.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3 pr-4 font-mono font-semibold text-sky-300 whitespace-nowrap">
                          <div>{d.batchId}</div>
                          <div className="text-[11px] text-slate-500 font-normal flex items-center gap-1">
                            <span>{d.warehouseBatchCode}</span>
                            {d.coldChain && <Snowflake className="w-3 h-3 text-cyan-400" />}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-100">{d.campName}</div>
                          <div className="text-slate-400">{d.resource}</div>
                        </td>
                        <td className="py-3 pr-4 font-mono text-slate-300">
                          <div>
                            {d.driverId} ({d.driverName})
                          </div>
                          <div className="text-slate-400">Lead: {d.campLeadId}</div>
                        </td>
                        <td className="py-3 pr-4 font-mono tabular-nums">
                          <div className="text-slate-200">
                            Dispatched: {d.approvedQty} {RESOURCE_UNIT[d.resource]}
                          </div>
                          <div className="text-amber-300 flex items-center gap-2">
                            <span>PIN: {d.handoverPin}</span>
                            {d.pinLocked && (
                              <span className="text-rose-400 font-semibold">[PIN LOCKED]</span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center px-2.5 py-1 rounded border text-[11px] font-medium whitespace-nowrap ${statusBadgeStyle(
                                d.status
                              )}`}
                            >
                              {d.status === 'Verified — Shortage Flagged' && d.handover
                                ? `Verified — Shortage Flagged (${d.handover.missingQty + d.handover.damagedQty} short)`
                                : d.status}
                            </span>
                            {d.handover?.photoProof && (
                              <button
                                type="button"
                                onClick={() => setPhotoPreviewRecord(d)}
                                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                                  d.handover.photoProof.status === 'Photo Queued Offline'
                                    ? 'bg-orange-500/15 text-orange-300 border-orange-500/30'
                                    : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                                }`}
                              >
                                <Camera className="w-3 h-3" />
                                <span>{d.handover.photoProof.status}</span>
                              </button>
                            )}
                          </div>
                          {d.handover && (
                            <div className="mt-1 text-[11px] font-mono tabular-nums text-slate-400">
                              Rec {d.handover.receivedQty} + Dmg {d.handover.damagedQty} + Miss {d.handover.missingQty} · {d.handover.distanceMeters}m
                            </div>
                          )}
                        </td>
                        <td className="py-3 text-right">
                          {d.status === 'In-Transit' ? (
                            <button
                              type="button"
                              onClick={() => setHandoverTargetId(d.id)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <ClipboardCheck className="w-3.5 h-3.5" />
                              <span>Verify Handover (Offline GPS + PIN + Photo)</span>
                            </button>
                          ) : d.status === 'Queued Offline — Pending Sync' ? (
                            <span className="inline-flex items-center gap-1 text-orange-300 font-medium whitespace-nowrap">
                              <WifiOff className="w-3.5 h-3.5" />
                              Queued Offline
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-medium whitespace-nowrap">
                              <ShieldCheck className="w-3.5 h-3.5" />
                              Audited
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* ROW 4: TRANSPARENT AI PRIORITY ENGINE */}
            <section className="bg-slate-900 border border-slate-800 rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Transparent AI Priority Engine
                  </h2>
                  <p className="text-xs text-slate-400">
                    Formula: <span className="font-mono text-slate-200">Severity Weight (35) + Unmet Need Ratio (30) + Vulnerability Index (20) + FEFO Urgency (15) = 0–100</span>
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {prioritizedNeeds.length} unmet camp need(s)
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-xs text-slate-400">
                      <th className="py-2.5 pr-4 font-medium">Rank</th>
                      <th className="py-2.5 pr-4 font-medium">Score</th>
                      <th className="py-2.5 pr-4 font-medium">Camp & Severity</th>
                      <th className="py-2.5 pr-4 font-medium">Resource</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Requested</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Delivered</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Locked / Transit</th>
                      <th className="py-2.5 pr-4 font-medium text-right">Unmet Need</th>
                      <th className="py-2.5 font-medium">Auditable Math</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/80 text-xs">
                    {prioritizedNeeds.slice(0, 12).map((n, idx) => {
                      const sev = severityClasses(n.severity);
                      return (
                        <tr key={n.key} className="hover:bg-slate-800/30 transition-colors">
                          <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">#{idx + 1}</td>
                          <td className="py-2.5 pr-4 font-mono tabular-nums font-bold text-white">
                            {n.scoreBreakdown.total}
                          </td>
                          <td className="py-2.5 pr-4">
                            <span className="font-medium text-slate-100">{n.campName}</span>
                            <span className="mx-1.5 text-slate-600">·</span>
                            <span className={`font-medium ${sev.text}`}>{n.severity}</span>
                          </td>
                          <td className="py-2.5 pr-4 text-slate-200">{n.resource}</td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-slate-300">
                            {n.requested.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-emerald-400">
                            {n.delivered.toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-amber-300">
                            {(n.pendingLocked + n.inTransit).toLocaleString()}
                          </td>
                          <td className="py-2.5 pr-4 text-right font-mono tabular-nums font-semibold text-rose-300">
                            {n.unmetTotal.toLocaleString()}
                          </td>
                          <td className="py-2.5 font-mono tabular-nums text-slate-400">
                            {n.scoreBreakdown.severityWeight} + {n.scoreBreakdown.unmetRatioScore} + {n.scoreBreakdown.vulnerabilityScore} + {n.scoreBreakdown.fefoUrgencyScore} = {n.scoreBreakdown.total}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 2: SMART INTAKE PARSER & AFFECTED CAMPS (+ SURPLUS RE-ROUTE) */}
        {/* ================================================================ */}
        {activeTab === 'intake' && (
          <div className="space-y-6">
            <section className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                  <MessageSquarePlus className="w-4 h-4 text-sky-400" />
                  <span>AI Field Message / Voice-Note Parser (Unstructured Intake)</span>
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Paste messy WhatsApp/SMS ground notes in Telugu or English to register a new camp or update an existing camp&rsquo;s headcount and needs.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {SAMPLE_FIELD_MESSAGES.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setFieldMessageInput(preset.text);
                      handleParseMessage(preset.text);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 hover:border-sky-500/50 text-xs text-slate-300 transition-colors cursor-pointer"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                <div className="lg:col-span-6 flex flex-col space-y-2.5">
                  <textarea
                    rows={4}
                    value={fieldMessageInput}
                    onChange={(e) => setFieldMessageInput(e.target.value)}
                    placeholder="Paste WhatsApp / SMS field message..."
                    className="w-full flex-1 bg-slate-950 border border-slate-700 rounded-lg p-3 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => handleParseMessage()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Parse Field Message</span>
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6 bg-slate-950 border border-slate-800 rounded-lg p-4 flex flex-col justify-between space-y-3 text-xs">
                  {parsedPreview ? (
                    <>
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-200">
                            {matchingExistingCamp
                              ? `Matched Existing Camp: ${matchingExistingCamp.name}`
                              : 'Extracted New Camp Structure'}
                          </span>
                          <span className={`font-semibold ${severityClasses(parsedPreview.severity).text}`}>
                            {parsedPreview.severity} Severity
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-3 font-mono">
                          <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                            <div className="text-[11px] text-slate-400">Location</div>
                            <div className="text-slate-100 font-semibold mt-0.5">{parsedPreview.location}</div>
                          </div>
                          <div className="p-2.5 rounded bg-slate-900 border border-slate-800">
                            <div className="text-[11px] text-slate-400">Headcount</div>
                            <div className="text-slate-100 font-semibold mt-0.5 tabular-nums">
                              {parsedPreview.headcount.toLocaleString()} people
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 font-mono text-[11px]">
                          {RESOURCES.map((r) =>
                            parsedPreview.needs[r].requested > 0 ? (
                              <span
                                key={r}
                                className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-sky-300"
                              >
                                {r}: +{parsedPreview.needs[r].requested}
                              </span>
                            ) : null
                          )}
                        </div>

                        <div className="text-[11px] text-slate-400">
                          Signals: {parsedPreview.cues.join(' · ')}
                        </div>
                      </div>

                      <div className="flex justify-end pt-2 border-t border-slate-800">
                        <button
                          type="button"
                          onClick={handleApplyParsedCamp}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>
                            {matchingExistingCamp
                              ? `Update "${matchingExistingCamp.name}"`
                              : 'Register Parsed Camp'}
                          </span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-500">Click &ldquo;Parse Field Message&rdquo; to inspect extracted details.</div>
                  )}
                </div>
              </div>
            </section>

            {/* Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 bg-slate-900 border border-slate-800 rounded-xl p-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={campSearch}
                  onChange={(e) => setCampSearch(e.target.value)}
                  placeholder="Search camp name, ID, or sector..."
                  className="w-64 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
                  {(['All', 'Critical', 'High', 'Moderate'] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setSeverityFilter(lvl)}
                      className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                        severityFilter === lvl ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterCampModal(true)}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Manual Camp Registration</span>
              </button>
            </div>

            {/* Camp Cards with Mark Surplus / Re-Route */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {filteredCamps.map((camp) => {
                const sev = severityClasses(camp.severity);
                const totalDeliveredAtCamp = RESOURCES.reduce(
                  (s, r) => s + camp.needs[r].delivered,
                  0
                );
                return (
                  <div
                    key={camp.id}
                    className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="text-xs text-slate-400 font-mono">
                            {camp.id} · {camp.sector}
                            {camp.sourceTag ? ` · ${camp.sourceTag}` : ''}
                          </div>
                          <h3 className="font-display text-base font-semibold text-white mt-0.5">
                            {camp.name}
                          </h3>
                        </div>
                        <span
                          className={`px-2.5 py-1 rounded border text-xs font-semibold ${sev.bg} ${sev.text} ${sev.border}`}
                        >
                          {camp.severity}
                        </span>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-400 font-mono tabular-nums">
                        <span className="flex items-center gap-1">
                          <Users className="w-3.5 h-3.5 text-slate-500" />
                          Pop: {camp.population.toLocaleString()}
                        </span>
                        <span>Vuln: {camp.vulnerabilityIndex}/20</span>
                        <span>
                          GPS: {camp.lat.toFixed(4)}, {camp.lng.toFixed(4)}
                        </span>
                        <span>Lead: {camp.leadId}</span>
                      </div>

                      <div className="mt-4 divide-y divide-slate-800 border border-slate-800 rounded-lg overflow-hidden">
                        {RESOURCES.map((res) => {
                          const { requested, delivered } = camp.needs[res];
                          const unmet = Math.max(0, requested - delivered);
                          const pct = requested > 0 ? Math.min(100, Math.round((delivered / requested) * 100)) : 100;
                          return (
                            <div key={res} className="px-3 py-2.5 bg-slate-950/50 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-slate-200 font-medium">{res}</span>
                                <span className="font-mono tabular-nums text-slate-400">
                                  {delivered.toLocaleString()} / {requested.toLocaleString()} ({pct}%) ·{' '}
                                  <span className={unmet > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                                    {unmet} unmet
                                  </span>
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-800 text-xs">
                      <span className="font-mono text-slate-400">
                        {camp.surplusRerouted
                          ? `Surplus Re-Routed: ${camp.surplusRerouted} units`
                          : 'Stock Balance Nominal'}
                      </span>
                      <button
                        type="button"
                        disabled={totalDeliveredAtCamp <= 0}
                        onClick={() => setSurplusTargetCampId(camp.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-950 hover:bg-slate-800 disabled:opacity-40 text-amber-300 font-medium cursor-pointer"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        <span>Mark Surplus / Re-Route</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 3: FEEDBACK, QUERIES & COMPLAINT REDRESSAL DESK              */}
        {/* ================================================================ */}
        {activeTab === 'redressal' && (
          <div id="section-redressal" className="grid grid-cols-1 lg:grid-cols-12 gap-6 scroll-mt-20">
            {/* Submit Ticket Form */}
            <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Submit Complaint, Query, or Feedback
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Report missing stock, expired/damaged packs, baby food/insulin queries, or delivery feedback.
                  {networkMode === 'offline' ? ' Submissions queue offline automatically.' : ''}
                </p>
              </div>

              <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-950 border border-slate-800 rounded-lg">
                  {(['Complaint', 'Query', 'Feedback'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setNewTicketType(t)}
                      className={`py-1.5 rounded font-medium cursor-pointer ${
                        newTicketType === t
                          ? 'bg-sky-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Affected Camp</label>
                  <select
                    value={newTicketCampId}
                    onChange={(e) => setNewTicketCampId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                  >
                    {state.camps.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.id})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Submitted By (Camp Lead / Volunteer / Beneficiary)</label>
                  <input
                    type="text"
                    value={newTicketActor}
                    onChange={(e) => setNewTicketActor(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Subject</label>
                  <input
                    type="text"
                    required
                    value={newTicketSubject}
                    onChange={(e) => setNewTicketSubject(e.target.value)}
                    placeholder="e.g. Need extra infant formula & insulin packs"
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100 placeholder:text-slate-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-400 mb-1">Details</label>
                  <textarea
                    rows={3}
                    required
                    value={newTicketDesc}
                    onChange={(e) => setNewTicketDesc(e.target.value)}
                    placeholder="Describe discrepancy, damage, query, or field feedback..."
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg p-3 text-slate-100 placeholder:text-slate-500"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
                >
                  {networkMode === 'offline' ? `Queue ${newTicketType} Offline` : `Submit ${newTicketType}`}
                </button>
              </form>
            </div>

            {/* Ticket Redressal List */}
            <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Field Redressal & Ticket Queue
                  </h2>
                  <p className="text-xs text-slate-400">
                    Track open queries, escalated shortage/quality complaints, and resolution notes.
                  </p>
                </div>

                <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
                  {(['All', 'Open', 'Escalated', 'Resolved'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTicketFilter(st)}
                      className={`px-3 py-1 rounded text-xs font-medium cursor-pointer ${
                        ticketFilter === st ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {filteredTickets.length === 0 ? (
                <div className="border border-dashed border-slate-800 rounded-lg p-8 text-center text-xs text-slate-400">
                  No tickets match the selected status filter.
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredTickets.map((t) => (
                    <div
                      key={t.id}
                      className="p-4 rounded-lg bg-slate-950 border border-slate-800 space-y-2.5 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                            <span className="text-sky-300 font-semibold">{t.id}</span>
                            <span className="text-slate-500">·</span>
                            <span
                              className={
                                t.type === 'Complaint'
                                  ? 'text-rose-400 font-semibold'
                                  : t.type === 'Query'
                                  ? 'text-amber-300 font-semibold'
                                  : 'text-emerald-400 font-semibold'
                              }
                            >
                              {t.type}
                            </span>
                            <span className="text-slate-500">·</span>
                            <span className="text-slate-300">{t.campName}</span>
                            {t.queuedOffline && (
                              <span className="px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 border border-orange-500/40">
                                Queued Offline
                              </span>
                            )}
                          </div>
                          <h3 className="text-sm font-semibold text-white mt-1">{t.subject}</h3>
                        </div>

                        <span
                          className={`px-2.5 py-1 rounded border text-[11px] font-semibold ${
                            t.status === 'Escalated'
                              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
                              : t.status === 'Open'
                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          }`}
                        >
                          {t.status}
                        </span>
                      </div>

                      <p className="text-slate-300 leading-relaxed">{t.description}</p>

                      <div className="text-[11px] text-slate-500 font-mono">
                        By {t.submittedBy} · {t.createdAt}
                      </div>

                      {t.resolutionNote && (
                        <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/25 text-emerald-200">
                          Resolution: {t.resolutionNote}
                        </div>
                      )}

                      {t.status !== 'Resolved' && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
                          <input
                            type="text"
                            value={resolutionDrafts[t.id] ?? ''}
                            onChange={(e) =>
                              setResolutionDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))
                            }
                            placeholder="Resolution note (optional)..."
                            className="flex-1 min-w-[180px] bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                          />
                          {t.status !== 'Escalated' && (
                            <button
                              type="button"
                              onClick={() => handleUpdateTicketStatus(t.id, 'Escalated')}
                              className="px-3 py-1.5 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-300 font-medium cursor-pointer"
                            >
                              Escalate
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleUpdateTicketStatus(t.id, 'Resolved')}
                            className="px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
                          >
                            Resolve Ticket
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 4: ANALYTICS & MULTILINGUAL SITREP                           */}
        {/* ================================================================ */}
        {activeTab === 'analytics' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-5">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Supply vs. Demand & Leakage Variance Analytics
                </h2>
                <p className="text-xs text-slate-400">
                  Reconciles Dispatched = Verified Received + Damaged + Unexplained Missing across all categories.
                </p>
              </div>

              <div className="space-y-4">
                {RESOURCES.map((res) => {
                  const totalDemand = state.camps.reduce((s, c) => s + c.needs[res].requested, 0);
                  const totalDelivered = state.camps.reduce((s, c) => s + c.needs[res].delivered, 0);
                  const rt = resourceTotals[res];
                  const totalCapacity = rt.available + rt.reserved + totalDelivered;
                  const deliveredPct =
                    totalDemand > 0 ? Math.min(100, Math.round((totalDelivered / totalDemand) * 100)) : 100;
                  const capacityPct =
                    totalDemand > 0 ? Math.min(100, Math.round((totalCapacity / totalDemand) * 100)) : 100;

                  return (
                    <div key={res} className="p-4 rounded-lg bg-slate-950/60 border border-slate-800 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-medium text-sm text-white">
                          <span className="text-sky-400">
                            <ResourceIcon resource={res} />
                          </span>
                          <span>{res}</span>
                        </div>
                        <div className="font-mono text-xs tabular-nums text-slate-300">
                          Delivered {totalDelivered.toLocaleString()} / Demand {totalDemand.toLocaleString()} ({deliveredPct}%)
                        </div>
                      </div>

                      <div className="h-3 w-full bg-slate-800 rounded-full overflow-hidden flex">
                        <div style={{ width: `${deliveredPct}%` }} className="bg-emerald-500 h-full" />
                        <div
                          style={{ width: `${Math.max(0, capacityPct - deliveredPct)}%` }}
                          className="bg-sky-500/70 h-full"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                        <span>Avail: {rt.available.toLocaleString()}</span>
                        <span>Locked: {rt.reserved.toLocaleString()}</span>
                        <span>Dispatched: {rt.dispatched.toLocaleString()}</span>
                        <span className={rt.auditMissing > 0 ? 'text-rose-400 font-semibold' : ''}>
                          Leakage/Missing Hold: {rt.auditMissing}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
                    <Globe className="w-4 h-4 text-sky-400" />
                    <span>Multilingual Field Situation Brief (SITREP)</span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Instant ground brief in English, Telugu, Hindi, and Spanish
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg">
                  {(
                    [
                      { code: 'en', label: 'English' },
                      { code: 'te', label: 'తెలుగు' },
                      { code: 'hi', label: 'हिन्दी' },
                      { code: 'es', label: 'Español' },
                    ] as const
                  ).map((lang) => (
                    <button
                      key={lang.code}
                      type="button"
                      onClick={() => setBriefLang(lang.code)}
                      className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                        briefLang === lang.code
                          ? 'bg-sky-500 text-slate-950 font-semibold'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>

                <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-slate-200 bg-slate-950 border border-slate-800 rounded-lg p-4">
                  {situationBrief}
                </pre>
              </div>

              <div className="flex items-center justify-between gap-3 pt-2">
                <span className="text-xs text-slate-500">Live deterministic summary</span>
                <button
                  type="button"
                  onClick={handleCopyBrief}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium cursor-pointer"
                >
                  {copiedBrief ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy SITREP</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* TAB 5: IMMUTABLE TAMPER-EVIDENT AUDIT TRAIL                      */}
        {/* ================================================================ */}
        {activeTab === 'audit' && (
          <section id="section-audit" className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Chronological Tamper-Evident Audit Trail
                </h2>
                <p className="text-xs text-slate-400">
                  Records approvals, lock releases, truck GPS arrivals, geo-fence checks, PIN lockouts, photo proofs, surplus re-routes, tickets, and offline syncs.
                </p>
              </div>

              <select
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value as 'ALL' | AuditCategory)}
                className="bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-200"
              >
                <option value="ALL">All Event Categories</option>
                <option value="ALLOCATION">Allocations</option>
                <option value="BACKORDER">Backorders</option>
                <option value="DISPATCH">Dispatches</option>
                <option value="TRUCK_TRACKING">Truck Tracking</option>
                <option value="LOCK_RELEASE">Lock Releases</option>
                <option value="HANDOVER">Handovers</option>
                <option value="PHOTO_PROOF">Photo Proofs</option>
                <option value="SHORTAGE">Shortages & Damage</option>
                <option value="GEOFENCE_ALERT">Geo-Fence Alerts</option>
                <option value="ROLE_BLOCK">Role-Separation Blocks</option>
                <option value="PIN_LOCKOUT">PIN Lockouts</option>
                <option value="SURPLUS_REROUTE">Surplus Re-Routes</option>
                <option value="TICKET">Redressal Tickets</option>
                <option value="OFFLINE_SYNC">Offline Auto-Sync</option>
                <option value="INVENTORY">Inventory Batches</option>
                <option value="INTAKE_PARSER">Intake & Parser</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-xs text-slate-400">
                    <th className="py-2.5 pr-4 font-medium">Seq</th>
                    <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                    <th className="py-2.5 pr-4 font-medium">Category</th>
                    <th className="py-2.5 pr-4 font-medium">Actor</th>
                    <th className="py-2.5 pr-4 font-medium">Event Detail</th>
                    <th className="py-2.5 font-medium text-right">Chain Hash</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {filteredAudit.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-800/30">
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400">
                        #{String(entry.seq).padStart(3, '0')}
                      </td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                        {entry.timestamp}
                      </td>
                      <td className="py-2.5 pr-4 font-mono whitespace-nowrap">
                        <span
                          className={
                            entry.category === 'SHORTAGE' ||
                            entry.category === 'GEOFENCE_ALERT' ||
                            entry.category === 'ROLE_BLOCK' ||
                            entry.category === 'PIN_LOCKOUT'
                              ? 'text-rose-400 font-semibold'
                              : entry.category === 'OFFLINE_SYNC'
                              ? 'text-orange-300 font-semibold'
                              : entry.category === 'HANDOVER' ||
                                entry.category === 'DISPATCH' ||
                                entry.category === 'PHOTO_PROOF'
                              ? 'text-emerald-400 font-semibold'
                              : 'text-sky-300'
                          }
                        >
                          {entry.category}
                        </span>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-300 whitespace-nowrap">{entry.actor}</td>
                      <td className="py-2.5 pr-4 text-slate-200">{entry.summary}</td>
                      <td className="py-2.5 text-right font-mono text-slate-500">{entry.hash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>

      {/* ================================================================== */}
      {/* 5. COMMAND-CENTER WEBSITE FOOTER                                   */}
      {/* ================================================================== */}
      <footer className="mt-12 border-t border-slate-800 bg-slate-900/70 px-4 lg:px-6 pt-10 pb-6">
        <div className="max-w-[1440px] mx-auto space-y-8">
          {/* Multi-Column Website Footer Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-8">
            {/* Brand & Problem Statement Summary */}
            <div className="lg:col-span-4 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                  <Crosshair className="w-4 h-4" />
                </div>
                <span className="font-display text-base font-bold tracking-tight text-white">
                  ReliefSync AI
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-300">
                PS-L04: Logistics &amp; Supply Chain Intelligence — Emergency Relief and Essential Supplies Distribution.
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                Human-in-the-loop dispatch governance with FEFO expiry prioritization, 150m offline geo-fenced proof-of-handover, and chained-hash audit accountability.
              </p>
            </div>

            {/* Operations & Quick Jumps */}
            <div className="lg:col-span-3 space-y-3">
              <h3 className="text-xs font-semibold text-white tracking-wide">
                Operations &amp; Dispatch
              </h3>
              <ul className="space-y-2 text-xs text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('overview', 'section-map-fleet')}
                    className="hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Map &amp; Fleet
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('overview', 'section-inventory-ai')}
                    className="hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Inventory &amp; AI Dispatch
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('overview', 'section-handover-queue')}
                    className="hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Offline Handover Queue
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('intake')}
                    className="hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Smart Intake &amp; Camps
                  </button>
                </li>
              </ul>
            </div>

            {/* Governance & Reporting */}
            <div className="lg:col-span-2 space-y-3">
              <h3 className="text-xs font-semibold text-white tracking-wide">
                Governance &amp; Audit
              </h3>
              <ul className="space-y-2 text-xs text-slate-400">
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('redressal', 'section-redressal')}
                    className="hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Grievance Desk
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('analytics')}
                    className="hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Analytics &amp; SITREP
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={() => jumpToSection('audit', 'section-audit')}
                    className="hover:text-sky-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Audit Trail
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    onClick={handleResetScenario}
                    className="hover:text-amber-300 hover:underline transition-colors cursor-pointer text-left"
                  >
                    Reset Scenario Baseline
                  </button>
                </li>
              </ul>
            </div>

            {/* Live System Telemetry */}
            <div className="lg:col-span-3 space-y-3">
              <h3 className="text-xs font-semibold text-white tracking-wide">
                Live System Telemetry
              </h3>
              <dl className="space-y-2 text-xs">
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-400">Active Scenario</dt>
                  <dd className="font-medium text-slate-200 text-right truncate max-w-[180px]">
                    {scenario.name}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-400">Sync Status</dt>
                  <dd
                    className={`inline-flex items-center gap-1.5 font-mono tabular-nums font-medium ${
                      networkMode === 'online' ? 'text-emerald-400' : 'text-orange-300'
                    }`}
                  >
                    {networkMode === 'online' ? (
                      <>
                        <Wifi className="w-3 h-3 shrink-0" />
                        <span>Online · Synced</span>
                      </>
                    ) : (
                      <>
                        <WifiOff className="w-3 h-3 shrink-0" />
                        <span>Offline · {offlineQueueStats.total} Queued</span>
                      </>
                    )}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-400">Last Sync</dt>
                  <dd className="font-mono tabular-nums text-slate-300">
                    {networkMode === 'offline' ? `Pending (${lastSyncTimestamp})` : lastSyncTimestamp}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <dt className="text-slate-400">Audited Transactions</dt>
                  <dd>
                    <button
                      type="button"
                      onClick={() => jumpToSection('audit', 'section-audit')}
                      className="font-mono tabular-nums font-semibold text-sky-300 hover:underline cursor-pointer"
                    >
                      {state.auditLog.length.toLocaleString()} records
                    </button>
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          {/* Bottom Hairline Legal & Governance Strip */}
          <div className="pt-5 border-t border-slate-800 flex flex-col md:flex-row md:items-center md:justify-between gap-3 text-xs text-slate-400">
            <p className="flex items-center gap-2 text-slate-300 font-medium">
              <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                Simulation Prototype Only • Human-in-the-Loop Dispatch Governance • Powered by Google AI &amp; Cloud Architecture
              </span>
            </p>
            <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-[11px] text-slate-500">
              <span>{state.camps.length} camps</span>
              <span aria-hidden="true">·</span>
              <span>{trackedShipments.length} shipments</span>
              <span aria-hidden="true">·</span>
              <span>{totals.openTickets} open tickets</span>
              <span aria-hidden="true">·</span>
              <span>© 2026 ReliefSync AI</span>
            </div>
          </div>
        </div>
      </footer>

      {/* ================================================================== */}
      {/* MODAL 1: REGISTER NEW AFFECTED CAMP                                */}
      {/* ================================================================== */}
      {showRegisterCampModal && (
        <RegisterCampModal
          hubLat={scenario.hubLat}
          hubLng={scenario.hubLng}
          onClose={() => setShowRegisterCampModal(false)}
          onSubmit={(newCamp) => {
            setState((prev) => ({
              ...prev,
              camps: [newCamp, ...prev.camps],
              auditLog: appendAudit(
                prev.auditLog,
                'INTAKE_PARSER',
                'Human Coordinator',
                `Registered relief camp "${newCamp.name}" (${newCamp.id}) · Severity ${newCamp.severity} · Pop ${newCamp.population.toLocaleString()} · GPS ${newCamp.lat.toFixed(4)}, ${newCamp.lng.toFixed(4)}.`
              ),
            }));
            setShowRegisterCampModal(false);
            triggerToast(`Registered "${newCamp.name}" and cached its 150m geo-fence.`);
          }}
        />
      )}

      {/* ================================================================== */}
      {/* MODAL 2: ADD FEFO / COLD-CHAIN WAREHOUSE BATCH                     */}
      {/* ================================================================== */}
      {showAddStockModal && (
        <AddStockModal
          onClose={() => setShowAddStockModal(false)}
          onSubmit={(resource, qty, batchCode, daysToExpiry, coldChain) => {
            const newBatch: WarehouseBatch = {
              id: `WB-${Date.now().toString(36).toUpperCase()}`,
              batchCode,
              resource,
              available: qty,
              reserved: 0,
              dispatched: 0,
              auditMissing: 0,
              daysToExpiry,
              coldChain,
              expiryLabel:
                daysToExpiry === null
                  ? 'Non-Perishable'
                  : daysToExpiry <= 5
                  ? `${daysToExpiry}d · FEFO Urgent`
                  : `${daysToExpiry}d Shelf-Life`,
            };
            setState((prev) => ({
              ...prev,
              batches: [...prev.batches, newBatch],
              auditLog: appendAudit(
                prev.auditLog,
                'INVENTORY',
                'Warehouse Officer',
                `Added batch ${batchCode}: +${qty.toLocaleString()} ${resource} (${newBatch.expiryLabel}${coldChain ? ' · Cold-Chain 2–8°C' : ''}).`
              ),
            }));
            setShowAddStockModal(false);
            triggerToast(`Added ${qty.toLocaleString()} ${resource} (${batchCode}) to central stock.`);
          }}
        />
      )}

      {/* ================================================================== */}
      {/* MODAL 3: MARK SURPLUS / RE-ROUTE EXCESS CAMP STOCK                 */}
      {/* ================================================================== */}
      {surplusTargetCamp && (
        <SurplusRerouteModal
          sourceCamp={surplusTargetCamp}
          allCamps={state.camps}
          onClose={() => setSurplusTargetCampId(null)}
          onReroute={(resource, qty, destinationId) => {
            setState((prev) => {
              const nextCamps: ReliefCamp[] = JSON.parse(JSON.stringify(prev.camps));
              const nextBatches: WarehouseBatch[] = JSON.parse(JSON.stringify(prev.batches));
              const srcIdx = nextCamps.findIndex((c) => c.id === surplusTargetCamp.id);
              if (srcIdx < 0) return prev;

              const actualQty = Math.min(qty, nextCamps[srcIdx].needs[resource].delivered);
              if (actualQty <= 0) return prev;

              nextCamps[srcIdx].needs[resource].delivered -= actualQty;
              nextCamps[srcIdx].surplusRerouted = (nextCamps[srcIdx].surplusRerouted ?? 0) + actualQty;

              let destLabel = 'Central Warehouse Hub';
              if (destinationId === 'WAREHOUSE') {
                nextBatches.push({
                  id: `WB-RET-${Date.now().toString(36).toUpperCase()}`,
                  batchCode: `RET-${surplusTargetCamp.id}`,
                  resource,
                  available: actualQty,
                  reserved: 0,
                  dispatched: 0,
                  auditMissing: 0,
                  daysToExpiry: 14,
                  expiryLabel: '14d · Re-Routed Surplus',
                  coldChain: false,
                });
              } else {
                const dstIdx = nextCamps.findIndex((c) => c.id === destinationId);
                if (dstIdx >= 0) {
                  nextCamps[dstIdx].needs[resource].delivered += actualQty;
                  destLabel = nextCamps[dstIdx].name;
                }
              }

              return {
                ...prev,
                camps: nextCamps,
                batches: nextBatches,
                auditLog: appendAudit(
                  prev.auditLog,
                  'SURPLUS_REROUTE',
                  'Human Coordinator',
                  `Re-routed ${actualQty} surplus ${resource} from ${surplusTargetCamp.name} to ${destLabel}.`
                ),
              };
            });
            setSurplusTargetCampId(null);
            triggerToast(`Re-routed ${qty} surplus ${resource} from ${surplusTargetCamp.name}.`);
          }}
        />
      )}

      {/* ================================================================== */}
      {/* MODAL 4: GEO-TAGGED PHOTO PROOF VIEWER                             */}
      {/* ================================================================== */}
      {photoPreviewRecord?.handover?.photoProof && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-slate-900 border border-slate-700 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Geo-Tagged Photo Proof · {photoPreviewRecord.batchId}
                </h3>
                <p className="text-xs text-slate-400 font-mono">
                  {photoPreviewRecord.handover.photoProof.stampText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPhotoPreviewRecord(null)}
                className="text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={photoPreviewRecord.handover.photoProof.dataUrl}
              alt={`Geo-tagged unload proof for ${photoPreviewRecord.batchId}`}
              className="w-full rounded-lg border border-slate-800 object-cover max-h-72"
            />
            <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
              <span>Status: {photoPreviewRecord.handover.photoProof.status}</span>
              <span>Captured: {photoPreviewRecord.handover.photoProof.capturedAt}</span>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* MODAL 5: OFFLINE PROOF-OF-HANDOVER (GPS + PIN + PHOTO + KEYPAD)    */}
      {/* ================================================================== */}
      {handoverAllocation && (
        <ProofOfHandoverModal
          scenarioId={scenarioId}
          allocation={handoverAllocation}
          camp={state.camps.find((c) => c.id === handoverAllocation.campId) ?? null}
          networkMode={networkMode}
          onClose={() => setHandoverTargetId(null)}
          onAuditEvent={(category, actor, summary) => {
            setState((prev) => ({
              ...prev,
              auditLog: appendAudit(prev.auditLog, category, actor, summary),
            }));
          }}
          onPinAttempt={(attempts, locked) => {
            setState((prev) => {
              const nextLog = locked
                ? appendAudit(
                    prev.auditLog,
                    'PIN_LOCKOUT',
                    'Offline PIN Guard',
                    `PIN LOCKOUT / SUSPICIOUS ATTEMPT on ${handoverAllocation.batchId} (${handoverAllocation.campName}): 3 invalid 6-digit PIN attempts.`
                  )
                : prev.auditLog;
              return {
                ...prev,
                allocations: prev.allocations.map((a) =>
                  a.id === handoverAllocation.id
                    ? { ...a, wrongPinAttempts: attempts, pinLocked: locked }
                    : a
                ),
                auditLog: nextLog,
              };
            });
          }}
          onResetPinLock={() => {
            setState((prev) => ({
              ...prev,
              allocations: prev.allocations.map((a) =>
                a.id === handoverAllocation.id
                  ? { ...a, wrongPinAttempts: 0, pinLocked: false }
                  : a
              ),
              auditLog: appendAudit(
                prev.auditLog,
                'PIN_LOCKOUT',
                'Human Coordinator Override',
                `Coordinator cleared PIN lockout on ${handoverAllocation.batchId} after identity verification.`
              ),
            }));
            triggerToast(`Coordinator cleared PIN lockout on ${handoverAllocation.batchId}.`);
          }}
          onConfirmHandover={(verification, finalStatus) => {
            setState((prev) => {
              const nextBatches: WarehouseBatch[] = JSON.parse(JSON.stringify(prev.batches));
              const nextCamps: ReliefCamp[] = JSON.parse(JSON.stringify(prev.camps));
              let nextLog = [...prev.auditLog];
              const totalShort = verification.damagedQty + verification.missingQty;

              if (networkMode === 'online') {
                const cIdx = nextCamps.findIndex((c) => c.id === handoverAllocation.campId);
                if (cIdx >= 0) {
                  nextCamps[cIdx].needs[handoverAllocation.resource].delivered +=
                    verification.receivedQty;
                }
                if (totalShort > 0) {
                  const bIdx = nextBatches.findIndex(
                    (b) => b.id === handoverAllocation.warehouseBatchId
                  );
                  if (bIdx >= 0) {
                    nextBatches[bIdx].auditMissing += totalShort;
                  }
                }
                nextLog = appendAudit(
                  nextLog,
                  totalShort > 0 ? 'SHORTAGE' : 'HANDOVER',
                  verification.receiverId,
                  `Verified ${handoverAllocation.batchId} (${handoverAllocation.campName}): Dispatched ${handoverAllocation.approvedQty} = Received ${verification.receivedQty} + Damaged ${verification.damagedQty} + Unexplained Missing ${verification.missingQty} · Fence ${verification.distanceMeters}m${
                    verification.witnessChecked ? ` · Witness: ${verification.witnessNote}` : ''
                  }.`
                );
                if (verification.photoProof) {
                  nextLog = appendAudit(
                    nextLog,
                    'PHOTO_PROOF',
                    verification.receiverId,
                    `Geo-tagged photo proof uploaded & synced for ${handoverAllocation.batchId}: ${verification.photoProof.stampText}.`
                  );
                }
              } else {
                nextLog = appendAudit(
                  nextLog,
                  'HANDOVER',
                  verification.receiverId,
                  `[QUEUED OFFLINE] Verified locally for ${handoverAllocation.batchId}: Received ${verification.receivedQty}, Damaged ${verification.damagedQty}, Missing ${verification.missingQty} · Fence ${verification.distanceMeters}m${
                    verification.photoProof ? ' · Photo Queued Offline' : ''
                  }.`
                );
              }

              return {
                ...prev,
                batches: nextBatches,
                camps: nextCamps,
                allocations: prev.allocations.map((a) =>
                  a.id === handoverAllocation.id
                    ? {
                        ...a,
                        status: finalStatus,
                        handover: verification,
                        truckProgress: 100,
                      }
                    : a
                ),
                auditLog: nextLog,
              };
            });

            setHandoverTargetId(null);
            if (networkMode === 'online') {
              setLastSyncTimestamp(nowTimestamp());
            }
            if (networkMode === 'offline') {
              triggerToast(`Verified offline and queued ${handoverAllocation.batchId} for auto-sync.`);
            } else if (verification.damagedQty + verification.missingQty > 0) {
              triggerToast(
                `Shortage Flagged: ${verification.receivedQty} credited to camp, ${
                  verification.damagedQty + verification.missingQty
                } units locked in audit bucket.`
              );
            } else {
              triggerToast(`Handover & photo proof verified complete for ${handoverAllocation.batchId}.`);
            }
          }}
        />
      )}
    </div>
  );
}

// ============================================================================
// INTERACTIVE TACTICAL SVG MAP WITH LIVE MOVING TRUCKS & 150m GEO-FENCES
// ============================================================================

function TacticalSvgMap({
  scenario,
  camps,
  allocations,
  selectedCampId,
  onSelectCamp,
}: {
  scenario: ScenarioConfig;
  camps: ReliefCamp[];
  allocations: AllocationRecord[];
  selectedCampId: string | null;
  onSelectCamp: (id: string | null) => void;
}) {
  const points = [
    { lat: scenario.hubLat, lng: scenario.hubLng },
    ...camps.map((c) => ({ lat: c.lat, lng: c.lng })),
  ];

  const minLat = Math.min(...points.map((p) => p.lat));
  const maxLat = Math.max(...points.map((p) => p.lat));
  const minLng = Math.min(...points.map((p) => p.lng));
  const maxLng = Math.max(...points.map((p) => p.lng));

  const latSpan = Math.max(0.18, maxLat - minLat);
  const lngSpan = Math.max(0.18, maxLng - minLng);

  const width = 640;
  const height = 300;
  const padX = 72;
  const padY = 44;

  const project = (lat: number, lng: number) => {
    const x = padX + ((lng - minLng) / lngSpan) * (width - padX * 2);
    const y = height - padY - ((lat - minLat) / latSpan) * (height - padY * 2);
    return { x, y };
  };

  const hubPt = project(scenario.hubLat, scenario.hubLng);
  const inTransit = allocations.filter((a) => a.status === 'In-Transit');

  return (
    <div className="relative bg-slate-950 border border-slate-800 rounded-lg overflow-hidden">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-68 select-none"
        role="img"
        aria-label={`Tactical supply map for ${scenario.name}`}
      >
        <defs>
          <pattern id="tacGrid" width="32" height="32" patternUnits="userSpaceOnUse">
            <path d="M 32 0 L 0 0 0 32" fill="none" stroke="rgba(148,163,184,0.07)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width={width} height={height} fill="url(#tacGrid)" />

        {camps.map((camp) => {
          const pt = project(camp.lat, camp.lng);
          const campAlloc = allocations.filter((a) => a.campId === camp.id);
          const hasTransit = campAlloc.some(
            (a) => a.status === 'In-Transit' || a.status === 'Queued Offline — Pending Sync'
          );
          const hasVerified = campAlloc.some(
            (a) => a.status === 'Verified — Complete' || a.status === 'Verified — Shortage Flagged'
          );
          return (
            <line
              key={`route-${camp.id}`}
              x1={hubPt.x}
              y1={hubPt.y}
              x2={pt.x}
              y2={pt.y}
              stroke={hasTransit ? '#38bdf8' : hasVerified ? '#10b981' : 'rgba(148,163,184,0.2)'}
              strokeWidth={hasTransit ? 2.2 : 1.25}
              strokeDasharray={hasTransit ? '6 4' : hasVerified ? undefined : '3 4'}
            />
          );
        })}

        <g transform={`translate(${hubPt.x}, ${hubPt.y})`}>
          <circle r="15" fill="rgba(14, 165, 233, 0.14)" stroke="#38bdf8" strokeWidth="1.5" />
          <rect x="-5" y="-5" width="10" height="10" rx="2" fill="#38bdf8" />
          <text y="26" textAnchor="middle" className="fill-sky-300 text-[10px] font-semibold">
            HUB · {scenario.hubName.split(' ')[0]}
          </text>
        </g>

        {camps.map((camp) => {
          const pt = project(camp.lat, camp.lng);
          const sev = severityClasses(camp.severity);
          const isSelected = selectedCampId === camp.id;
          const truckInside = inTransit.some((t) => {
            if (t.campId !== camp.id) return false;
            const d = haversineDistanceMeters(
              camp.lat,
              camp.lng,
              t.truckLat ?? scenario.hubLat,
              t.truckLng ?? scenario.hubLng
            );
            return d <= GEOFENCE_RADIUS_METERS;
          });

          return (
            <g
              key={camp.id}
              transform={`translate(${pt.x}, ${pt.y})`}
              onClick={() => onSelectCamp(isSelected ? null : camp.id)}
              className="cursor-pointer"
            >
              <circle
                r={truckInside ? 20 : isSelected ? 19 : 15}
                fill={truckInside ? 'rgba(16, 185, 129, 0.12)' : 'transparent'}
                stroke={truckInside ? '#10b981' : sev.dotHex}
                strokeOpacity={truckInside ? 0.95 : isSelected ? 0.8 : 0.35}
                strokeWidth={truckInside ? 1.75 : 1}
                strokeDasharray="3 2"
              />
              <circle r="6" fill={sev.dotHex} stroke="#020617" strokeWidth="2" />
              <text y="-14" textAnchor="middle" className="fill-slate-200 text-[10px] font-medium">
                {camp.name.split(' ').slice(0, 2).join(' ')}
              </text>
            </g>
          );
        })}

        {inTransit.map((t) => {
          const camp = camps.find((c) => c.id === t.campId);
          if (!camp) return null;
          const pos = project(t.truckLat ?? scenario.hubLat, t.truckLng ?? scenario.hubLng);
          const dist = haversineDistanceMeters(
            camp.lat,
            camp.lng,
            t.truckLat ?? scenario.hubLat,
            t.truckLng ?? scenario.hubLng
          );
          const inside = dist <= GEOFENCE_RADIUS_METERS;

          return (
            <g key={`truck-${t.id}`} transform={`translate(${pos.x}, ${pos.y})`}>
              <circle r="10" fill={inside ? '#10b981' : '#0ea5e9'} stroke="#020617" strokeWidth="2" />
              <text y="3.5" textAnchor="middle" className="fill-slate-950 text-[8.5px] font-bold font-mono">
                TRK
              </text>
              <text
                y="20"
                textAnchor="middle"
                className={`text-[9px] font-mono font-semibold ${
                  inside ? 'fill-emerald-300' : 'fill-sky-300'
                }`}
              >
                {t.batchId}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="px-3 py-2 border-t border-slate-800 bg-slate-900/70 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
        <span>Dashed rings show 150m camp geo-fences (Emerald when truck enters perimeter)</span>
        <span className="font-mono">Click camp marker for needs</span>
      </div>
    </div>
  );
}

function SelectedCampQuickBar({
  camp,
  onClose,
}: {
  camp: ReliefCamp | null;
  onClose: () => void;
}) {
  if (!camp) return null;
  const sev = severityClasses(camp.severity);

  return (
    <div className="mt-3 p-3 rounded-lg bg-slate-950 border border-slate-700 flex flex-wrap items-center justify-between gap-4 text-xs">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-white">{camp.name}</span>
          <span className={`font-medium ${sev.text}`}>· {camp.severity}</span>
          <span className="text-slate-500 font-mono">
            {camp.lat.toFixed(4)}, {camp.lng.toFixed(4)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-slate-400 font-mono tabular-nums">
          {RESOURCES.map((r) => {
            const unmet = Math.max(0, camp.needs[r].requested - camp.needs[r].delivered);
            return (
              <span key={r}>
                {r}: <strong className="text-slate-200">{unmet}</strong> unmet
              </span>
            );
          })}
        </div>
      </div>
      <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200 p-1">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

// ============================================================================
// MODAL: REGISTER CAMP
// ============================================================================

function RegisterCampModal({
  hubLat,
  hubLng,
  onClose,
  onSubmit,
}: {
  hubLat: number;
  hubLng: number;
  onClose: () => void;
  onSubmit: (camp: ReliefCamp) => void;
}) {
  const [name, setName] = useState('');
  const [sector, setSector] = useState('Zone F · Forward Sector');
  const [lat, setLat] = useState(String((hubLat + 0.14).toFixed(4)));
  const [lng, setLng] = useState(String((hubLng + 0.12).toFixed(4)));
  const [population, setPopulation] = useState('1800');
  const [severity, setSeverity] = useState<SeverityLevel>('High');
  const [vulnerability, setVulnerability] = useState('15');
  const [leadId, setLeadId] = useState('LEAD-F.Officer');
  const [water, setWater] = useState('450');
  const [food, setFood] = useState('360');
  const [medical, setMedical] = useState('120');
  const [tarps, setTarps] = useState('200');
  const [error, setError] = useState<string | null>(null);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Camp name is required.');
      return;
    }
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) {
      setError('Valid coordinates are required.');
      return;
    }
    onSubmit({
      id: `CMP-${Math.floor(400 + Math.random() * 500)}`,
      name: name.trim(),
      sector: sector.trim() || 'Forward Sector',
      lat: latNum,
      lng: lngNum,
      population: Math.max(10, Number(population) || 500),
      vulnerabilityIndex: Math.max(0, Math.min(20, Number(vulnerability) || 12)),
      severity,
      leadId: leadId.trim() || 'LEAD-FIELD',
      needs: {
        'Clean Water': { requested: Math.max(0, Number(water) || 0), delivered: 0 },
        'Food Kits': { requested: Math.max(0, Number(food) || 0), delivered: 0 },
        'Medical Packs': { requested: Math.max(0, Number(medical) || 0), delivered: 0 },
        'Shelter Tarps': { requested: Math.max(0, Number(tarps) || 0), delivered: 0 },
      },
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-white">Register Affected Relief Camp</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-4 text-xs">
          {error && (
            <div className="p-2.5 rounded bg-rose-500/10 border border-rose-500/30 text-rose-300">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Camp Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Tallarevu Evacuation Point"
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Sector / Zone</label>
              <input
                type="text"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Latitude</label>
              <input
                type="text"
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Longitude</label>
              <input
                type="text"
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Population</label>
              <input
                type="number"
                min={10}
                value={population}
                onChange={(e) => setPopulation(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Vuln (0-20)</label>
              <input
                type="number"
                min={0}
                max={20}
                value={vulnerability}
                onChange={(e) => setVulnerability(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Severity Level</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as SeverityLevel)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                <option value="Critical">Critical (Weight 35)</option>
                <option value="High">High (Weight 23)</option>
                <option value="Moderate">Moderate (Weight 12)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Camp Lead ID</label>
              <input
                type="text"
                value={leadId}
                onChange={(e) => setLeadId(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-800">
            <div>
              <label className="block text-slate-400 mb-1">Clean Water</label>
              <input
                type="number"
                min={0}
                value={water}
                onChange={(e) => setWater(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Food Kits</label>
              <input
                type="number"
                min={0}
                value={food}
                onChange={(e) => setFood(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Medical Packs</label>
              <input
                type="number"
                min={0}
                value={medical}
                onChange={(e) => setMedical(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Shelter Tarps</label>
              <input
                type="number"
                min={0}
                value={tarps}
                onChange={(e) => setTarps(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold cursor-pointer"
            >
              Register Camp
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// MODAL: ADD WAREHOUSE STOCK BATCH (FEFO & COLD-CHAIN)
// ============================================================================

function AddStockModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (
    resource: ResourceType,
    qty: number,
    batchCode: string,
    daysToExpiry: number | null,
    coldChain: boolean
  ) => void;
}) {
  const [resource, setResource] = useState<ResourceType>('Medical Packs');
  const [qty, setQty] = useState('250');
  const [batchCode, setBatchCode] = useState(`SUP-${Math.floor(100 + Math.random() * 899)}`);
  const [shelfLife, setShelfLife] = useState('4');
  const [coldChain, setColdChain] = useState(true);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Math.max(1, Math.floor(Number(qty) || 0));
    const days = shelfLife === 'none' ? null : Math.max(1, Number(shelfLife) || 30);
    onSubmit(resource, n, batchCode.trim() || 'SUP-INBOUND', days, coldChain);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-white">
            Add Warehouse Batch (FEFO & Cold-Chain)
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Resource Category</label>
            <select
              value={resource}
              onChange={(e) => setResource(e.target.value as ResourceType)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            >
              {RESOURCES.map((r) => (
                <option key={r} value={r}>
                  {r} ({RESOURCE_UNIT[r]})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Quantity</label>
              <input
                type="number"
                min={1}
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Batch Code</label>
              <input
                type="text"
                value={batchCode}
                onChange={(e) => setBatchCode(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Shelf-Life / Expiry Window (FEFO)</label>
            <select
              value={shelfLife}
              onChange={(e) => setShelfLife(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            >
              <option value="2">2 Days — Near Expiry (FEFO Urgent)</option>
              <option value="4">4 Days — Perishable (FEFO Priority)</option>
              <option value="30">30 Days — Standard Shelf-Life</option>
              <option value="90">90 Days — Long Shelf-Life</option>
              <option value="none">Non-Perishable</option>
            </select>
          </div>

          <label className="flex items-center gap-2.5 p-3 rounded-lg bg-slate-950 border border-slate-800 cursor-pointer text-cyan-300">
            <input
              type="checkbox"
              checked={coldChain}
              onChange={(e) => setColdChain(e.target.checked)}
              className="accent-cyan-400"
            />
            <Snowflake className="w-4 h-4 shrink-0" />
            <span>Cold-Chain Required (2–8°C Insulated Transport)</span>
          </label>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold cursor-pointer"
            >
              Add Batch to Stock
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// MODAL: MARK SURPLUS / RE-ROUTE EXCESS CAMP STOCK
// ============================================================================

function SurplusRerouteModal({
  sourceCamp,
  allCamps,
  onClose,
  onReroute,
}: {
  sourceCamp: ReliefCamp;
  allCamps: ReliefCamp[];
  onClose: () => void;
  onReroute: (resource: ResourceType, qty: number, destinationId: string) => void;
}) {
  const availableResources = RESOURCES.filter((r) => sourceCamp.needs[r].delivered > 0);
  const [resource, setResource] = useState<ResourceType>(availableResources[0] ?? 'Clean Water');
  const maxSurplus = sourceCamp.needs[resource].delivered;
  const [qty, setQty] = useState(String(Math.min(50, maxSurplus)));
  const [destinationId, setDestinationId] = useState<string>('WAREHOUSE');

  const otherCamps = allCamps.filter((c) => c.id !== sourceCamp.id);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = Math.max(1, Math.min(maxSurplus, Math.floor(Number(qty) || 1)));
    onReroute(resource, n, destinationId);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold text-white">
            Mark Surplus & Re-Route · {sourceCamp.name}
          </h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block text-slate-400 mb-1">Excess Resource at Camp</label>
            <select
              value={resource}
              onChange={(e) => {
                const nextRes = e.target.value as ResourceType;
                setResource(nextRes);
                setQty(String(Math.min(50, sourceCamp.needs[nextRes].delivered)));
              }}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            >
              {availableResources.map((r) => (
                <option key={r} value={r}>
                  {r} ({sourceCamp.needs[r].delivered} delivered)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-400 mb-1">
              Surplus Units to Re-Route (Max {maxSurplus})
            </label>
            <input
              type="number"
              min={1}
              max={maxSurplus}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-100"
            />
          </div>

          <div>
            <label className="block text-slate-400 mb-1">Re-Route Destination</label>
            <select
              value={destinationId}
              onChange={(e) => setDestinationId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            >
              <option value="WAREHOUSE">Return to Central Warehouse Available Pool</option>
              {otherCamps.map((c) => (
                <option key={c.id} value={c.id}>
                  Transfer Direct to {c.name} ({c.severity})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold cursor-pointer"
            >
              Confirm Surplus Re-Route
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ============================================================================
// MODAL: FAST OFFLINE PROOF-OF-HANDOVER (GPS + PIN + PHOTO + BLIND KEYPAD)
// ============================================================================

function ProofOfHandoverModal({
  scenarioId,
  allocation,
  camp,
  networkMode,
  onClose,
  onAuditEvent,
  onPinAttempt,
  onResetPinLock,
  onConfirmHandover,
}: {
  scenarioId: ScenarioId;
  allocation: AllocationRecord;
  camp: ReliefCamp | null;
  networkMode: NetworkMode;
  onClose: () => void;
  onAuditEvent: (category: AuditCategory, actor: string, summary: string) => void;
  onPinAttempt: (attempts: number, locked: boolean) => void;
  onResetPinLock: () => void;
  onConfirmHandover: (verification: HandoverVerification, finalStatus: AllocationStatus) => void;
}) {
  const cachedGeo = useMemo(() => {
    try {
      const raw = localStorage.getItem(geoCacheKey(scenarioId));
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, OfflineGeoFenceCacheEntry>;
        if (parsed[allocation.campId]) return parsed[allocation.campId];
      }
    } catch {
      // Fallback
    }
    return {
      campId: allocation.campId,
      campName: allocation.campName,
      lat: camp?.lat ?? 17.0,
      lng: camp?.lng ?? 81.8,
      radiusMeters: GEOFENCE_RADIUS_METERS,
      cachedAt: 'Local Cache',
    };
  }, [scenarioId, allocation.campId, allocation.campName, camp]);

  const cachedDispatch = useMemo(() => {
    try {
      const raw = localStorage.getItem(dispatchCacheKey(scenarioId));
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, OfflineDispatchCacheEntry>;
        if (parsed[allocation.id]) return parsed[allocation.id];
      }
    } catch {
      // Fallback
    }
    return null;
  }, [scenarioId, allocation.id]);

  const expectedPin = cachedDispatch?.handoverPin ?? allocation.handoverPin ?? '';
  const assignedDriver = cachedDispatch?.driverId ?? allocation.driverId ?? 'DRV-104';
  const assignedDriverName = cachedDispatch?.driverName ?? allocation.driverName ?? 'Driver';
  const defaultCampLead = cachedDispatch?.campLeadId ?? allocation.campLeadId ?? 'LEAD-CAMP';

  // 1. Dual-Custody Role Separation
  const [receiverId, setReceiverId] = useState(defaultCampLead);
  const roleConflict = receiverId.trim().toUpperCase() === assignedDriver.trim().toUpperCase();

  // 2. Offline GPS Geo-Fence Check (42m inside vs 4.2 km diversion)
  const [gpsMode, setGpsMode] = useState<'inside' | 'diversion'>('inside');
  const [gpsLat, setGpsLat] = useState((cachedGeo.lat + 0.00029).toFixed(5));
  const [gpsLng, setGpsLng] = useState((cachedGeo.lng + 0.00024).toFixed(5));

  const distanceMeters = useMemo(() => {
    const latNum = Number(gpsLat);
    const lngNum = Number(gpsLng);
    if (Number.isNaN(latNum) || Number.isNaN(lngNum)) return 99999;
    return haversineDistanceMeters(cachedGeo.lat, cachedGeo.lng, latNum, lngNum);
  }, [gpsLat, gpsLng, cachedGeo.lat, cachedGeo.lng]);

  const geoFencePassed = distanceMeters <= cachedGeo.radiusMeters;

  const handleSetFenceTest = (mode: 'inside' | 'diversion') => {
    setGpsMode(mode);
    if (mode === 'inside') {
      setGpsLat((cachedGeo.lat + 0.00029).toFixed(5));
      setGpsLng((cachedGeo.lng + 0.00024).toFixed(5));
    } else {
      setGpsLat((cachedGeo.lat + 0.0315).toFixed(5));
      setGpsLng((cachedGeo.lng + 0.0225).toFixed(5));
    }
  };

  // 3. Offline 6-Digit PIN + 3-Attempt Lockout
  const [pinInput, setPinInput] = useState('');
  const wrongAttempts = allocation.wrongPinAttempts ?? 0;
  const isLocked = Boolean(allocation.pinLocked);
  const pinMatches = pinInput.trim() === expectedPin;

  // 4. Anti-Collusion Blind Count + Keypad + Damaged Qty
  type BlindPreset = 'full' | 'ninety' | 'half' | 'custom';
  const [blindPreset, setBlindPreset] = useState<BlindPreset>('custom');
  const [activeKeypadField, setActiveKeypadField] = useState<'received' | 'damaged'>('received');
  const [customCountInput, setCustomCountInput] = useState('');
  const [damagedInput, setDamagedInput] = useState('0');

  // 5. Geo-Tagged Photo Proof
  const [photoProof, setPhotoProof] = useState<PhotoProof | null>(null);

  // 6. Optional Spot-Check Witness
  const [witnessChecked, setWitnessChecked] = useState(false);
  const [witnessNote, setWitnessNote] = useState('ASHA Worker K. Lakshmi');

  const [formError, setFormError] = useState<string | null>(null);

  const handleCaptureSimulatedPhoto = () => {
    const ts = nowTimestamp();
    const gpsLabel = `${gpsLat}, ${gpsLng} (${distanceMeters}m)`;
    const dataUrl = generateStampedUnloadPhoto(
      allocation.batchId ?? 'RLF',
      allocation.campName,
      allocation.resource,
      gpsLabel,
      ts
    );
    setPhotoProof({
      dataUrl,
      fileName: `${allocation.batchId}_unload_proof.png`,
      stampText: `${allocation.batchId} · ${allocation.campName} · ${gpsLabel} · ${ts}`,
      status: networkMode === 'offline' ? 'Photo Queued Offline' : 'Photo Synced',
      capturedAt: ts,
    });
  };

  const handleFilePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const ts = nowTimestamp();
      const gpsLabel = `${gpsLat}, ${gpsLng} (${distanceMeters}m)`;
      setPhotoProof({
        dataUrl: String(reader.result ?? ''),
        fileName: file.name,
        stampText: `${allocation.batchId} · ${allocation.campName} · ${gpsLabel} · ${ts}`,
        status: networkMode === 'offline' ? 'Photo Queued Offline' : 'Photo Synced',
        capturedAt: ts,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleKeypadPress = (digit: string) => {
    if (activeKeypadField === 'received') {
      setBlindPreset('custom');
      setCustomCountInput((prev) => (prev === '0' ? digit : (prev + digit).slice(0, 6)));
    } else {
      setDamagedInput((prev) => (prev === '0' ? digit : (prev + digit).slice(0, 5)));
    }
  };

  const handleKeypadBackspace = () => {
    if (activeKeypadField === 'received') {
      setBlindPreset('custom');
      setCustomCountInput((prev) => prev.slice(0, -1));
    } else {
      setDamagedInput((prev) => (prev.length <= 1 ? '0' : prev.slice(0, -1)));
    }
  };

  const handleKeypadClear = () => {
    if (activeKeypadField === 'received') {
      setBlindPreset('custom');
      setCustomCountInput('');
    } else {
      setDamagedInput('0');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (isLocked) {
      setFormError('Handover locked due to 3 invalid PIN attempts. Coordinator override required.');
      return;
    }

    if (!receiverId.trim()) {
      setFormError('Camp Receiver ID is required.');
      return;
    }

    if (roleConflict) {
      onAuditEvent(
        'ROLE_BLOCK',
        receiverId.trim(),
        `Blocked self-confirmation on ${allocation.batchId}: Receiver "${receiverId.trim()}" matches Driver "${assignedDriver}".`
      );
      setFormError(
        `Role Separation Violation: Driver ${assignedDriver} cannot self-confirm receipt. Select an independent Camp Receiver.`
      );
      return;
    }

    if (!geoFencePassed) {
      onAuditEvent(
        'GEOFENCE_ALERT',
        receiverId.trim(),
        `Geo-Fence Mismatch on ${allocation.batchId} (${allocation.campName}): Attempted handover ${(distanceMeters / 1000).toFixed(2)} km away (150m limit).`
      );
      setFormError(
        `Geo-Fence Mismatch Alert: Location is ${(distanceMeters / 1000).toFixed(2)} km (${distanceMeters}m) from camp, exceeding the 150m limit.`
      );
      return;
    }

    if (!pinMatches) {
      const nextWrong = wrongAttempts + 1;
      const nowLocked = nextWrong >= 3;
      onPinAttempt(nextWrong, nowLocked);
      setFormError(
        nowLocked
          ? 'PIN Lockout / Suspicious Attempt: 3 wrong PIN entries. Handover locked and logged.'
          : `Invalid 6-digit Handover PIN (${nextWrong}/3 attempts before lockout).`
      );
      return;
    }

    let receivedQty = 0;
    if (blindPreset === 'full') {
      receivedQty = allocation.approvedQty;
    } else if (blindPreset === 'ninety') {
      receivedQty = Math.round(allocation.approvedQty * 0.9);
    } else if (blindPreset === 'half') {
      receivedQty = Math.round(allocation.approvedQty * 0.5);
    } else {
      const parsed = Math.floor(Number(customCountInput));
      if (Number.isNaN(parsed) || parsed < 0 || customCountInput.trim() === '') {
        setFormError('Tap a 1-tap preset chip or enter physical count on the offline keypad.');
        return;
      }
      receivedQty = parsed;
    }

    const damagedQty = Math.max(0, Math.floor(Number(damagedInput) || 0));
    const missingQty = Math.max(0, allocation.approvedQty - receivedQty - damagedQty);
    const totalShortfall = damagedQty + missingQty;

    const finalStatus: AllocationStatus =
      networkMode === 'offline'
        ? 'Queued Offline — Pending Sync'
        : totalShortfall > 0
        ? 'Verified — Shortage Flagged'
        : 'Verified — Complete';

    onConfirmHandover(
      {
        receiverId: receiverId.trim(),
        receivedQty,
        damagedQty,
        missingQty,
        distanceMeters,
        gpsLat: Number(gpsLat),
        gpsLng: Number(gpsLng),
        geoFencePassed: true,
        pinVerified: true,
        witnessChecked,
        witnessNote: witnessChecked ? witnessNote.trim() : '',
        photoProof: photoProof
          ? {
              ...photoProof,
              status: networkMode === 'offline' ? 'Photo Queued Offline' : 'Photo Synced',
            }
          : undefined,
        verifiedAt: nowTimestamp(),
        synced: networkMode === 'online',
      },
      finalStatus
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-slate-900 border border-slate-700 rounded-xl p-5 sm:p-6 space-y-4 my-6">
        {/* Header — NEVER displays allocation.approvedQty */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-3.5">
          <div>
            <div className="flex items-center gap-2 text-xs text-sky-300 font-mono">
              <span>Batch {allocation.batchId}</span>
              <span>·</span>
              <span>{networkMode === 'offline' ? 'Offline Cache Verification' : 'Online Verification'}</span>
            </div>
            <h3 className="font-display text-lg font-semibold text-white mt-0.5">
              Offline Proof-of-Handover · {allocation.campName}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Cargo: <span className="text-slate-200 font-medium">{allocation.resource}</span> · Assigned Driver: <span className="font-mono text-slate-200">{assignedDriver} ({assignedDriverName})</span>
            </p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {formError && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* LEFT COLUMN: ROLE SEPARATION, GEO-FENCE, PIN, PHOTO PROOF */}
            <div className="space-y-3">
              {/* 1. Role Separation */}
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">1. Dual-Custody Role Separation</span>
                  <span className="font-mono text-[11px] text-slate-400">{assignedDriver}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReceiverId(defaultCampLead)}
                    className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                      receiverId === defaultCampLead
                        ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    {defaultCampLead}
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiverId('OFFICER-07')}
                    className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                      receiverId === 'OFFICER-07'
                        ? 'bg-sky-500/20 border-sky-500/40 text-sky-300'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    OFFICER-07
                  </button>
                  <button
                    type="button"
                    onClick={() => setReceiverId(assignedDriver)}
                    className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer ${
                      roleConflict
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                        : 'bg-slate-900 border-slate-700 text-rose-300'
                    }`}
                  >
                    Test Self ({assignedDriver})
                  </button>
                </div>
                <input
                  type="text"
                  value={receiverId}
                  onChange={(e) => setReceiverId(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
                />
                {roleConflict && (
                  <p className="text-rose-400 text-[11px] font-medium">
                    Blocked: Driver ID === Camp Receiver ID.
                  </p>
                )}
              </div>

              {/* 2. Offline GPS Geo-Fence Check */}
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">2. Offline GPS Geo-Fence (150m)</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      geoFencePassed ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {geoFencePassed
                      ? `${distanceMeters}m · Valid`
                      : `${(distanceMeters / 1000).toFixed(2)} km · Mismatch`}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleSetFenceTest('inside')}
                    className={`px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer ${
                      gpsMode === 'inside'
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                        : 'bg-slate-900 border-slate-700 text-slate-300'
                    }`}
                  >
                    Inside Camp Fence (42m)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSetFenceTest('diversion')}
                    className={`px-2 py-1.5 rounded border text-[11px] font-medium cursor-pointer ${
                      gpsMode === 'diversion'
                        ? 'bg-rose-500/20 border-rose-500/40 text-rose-300'
                        : 'bg-slate-900 border-slate-700 text-rose-300'
                    }`}
                  >
                    Off-Site / Diversion (4.2 km)
                  </button>
                </div>

                <div className="text-[11px] font-mono text-slate-500">
                  Truck: {gpsLat}, {gpsLng} · Camp: {cachedGeo.lat.toFixed(4)}, {cachedGeo.lng.toFixed(4)}
                </div>
              </div>

              {/* 3. Offline 6-Digit PIN + Lockout */}
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <label htmlFor="pin-verify" className="font-semibold text-slate-200">
                    3. Offline 6-Digit PIN
                  </label>
                  <span className="font-mono text-[11px] text-slate-400">
                    {isLocked ? (
                      <span className="text-rose-400 font-semibold">LOCKED (3/3)</span>
                    ) : (
                      `Strikes: ${wrongAttempts}/3`
                    )}
                  </span>
                </div>
                <input
                  id="pin-verify"
                  type="text"
                  maxLength={6}
                  disabled={isLocked}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder={isLocked ? 'Locked — Coordinator override required' : 'Enter 6-digit PIN'}
                  className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-2 font-mono tracking-widest text-sm text-white disabled:opacity-50"
                />
                {isLocked && (
                  <button
                    type="button"
                    onClick={onResetPinLock}
                    className="w-full py-1.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-semibold cursor-pointer"
                  >
                    Coordinator Override: Reset PIN Lockout
                  </button>
                )}
              </div>

              {/* 4. Geo-Tagged Photo Proof Upload */}
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-200">4. Geo-Tagged Photo Proof</span>
                  {photoProof && (
                    <span
                      className={`text-[11px] font-mono ${
                        photoProof.status === 'Photo Queued Offline'
                          ? 'text-orange-300'
                          : 'text-emerald-400'
                      }`}
                    >
                      {photoProof.status}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleCaptureSimulatedPhoto}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 text-[11px] font-medium cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Capture Stamped Unload Photo</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-medium cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Image</span>
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFilePhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {photoProof && (
                  <div className="mt-1.5 space-y-1">
                    <img
                      src={photoProof.dataUrl}
                      alt="Unload photo proof"
                      className="w-full h-24 object-cover rounded border border-slate-700"
                    />
                    <div className="text-[10px] font-mono text-slate-400 truncate">
                      {photoProof.stampText}
                    </div>
                  </div>
                )}
              </div>

              {/* Witness Spot-Check */}
              <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer text-slate-200 font-medium">
                  <input
                    type="checkbox"
                    checked={witnessChecked}
                    onChange={(e) => setWitnessChecked(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 accent-sky-400"
                  />
                  <UserCheck className="w-3.5 h-3.5 text-sky-400" />
                  <span>Ground Spot-Check Witness Present</span>
                </label>
                {witnessChecked && (
                  <input
                    type="text"
                    value={witnessNote}
                    onChange={(e) => setWitnessNote(e.target.value)}
                    placeholder="e.g. ASHA Worker / School Teacher ID"
                    className="w-full bg-slate-900 border border-slate-700 rounded px-2.5 py-1.5 text-xs text-slate-100"
                  />
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: ANTI-COLLUSION BLIND COUNT + LARGE OFFLINE NUMBER PAD */}
            <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-col justify-between space-y-3">
              <div className="space-y-3">
                <div>
                  <div className="font-semibold text-slate-200">
                    5. Blind Count Entry (Anti-Collusion)
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Expected dispatched quantity is hidden. Tap an arrival chip or use the offline keypad.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'full', label: 'Full Batch' },
                      { id: 'ninety', label: '90%' },
                      { id: 'half', label: 'Half' },
                      { id: 'custom', label: 'Custom Count' },
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setBlindPreset(chip.id)}
                      className={`px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer ${
                        blindPreset === chip.id
                          ? 'bg-sky-500 text-slate-950 border-sky-400 font-semibold'
                          : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Verified Received
                    </label>
                    <input
                      type="number"
                      min={0}
                      onFocus={() => setActiveKeypadField('received')}
                      value={blindPreset === 'custom' ? customCountInput : ''}
                      onChange={(e) => {
                        setBlindPreset('custom');
                        setCustomCountInput(e.target.value);
                      }}
                      placeholder={
                        blindPreset === 'full'
                          ? 'Full Batch'
                          : blindPreset === 'ninety'
                          ? '90% Arrival'
                          : blindPreset === 'half'
                          ? 'Half Load'
                          : '0'
                      }
                      className={`w-full bg-slate-900 border rounded-lg px-2.5 py-2 font-mono text-sm text-white ${
                        activeKeypadField === 'received' ? 'border-sky-500' : 'border-slate-700'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Damaged Units
                    </label>
                    <input
                      type="number"
                      min={0}
                      onFocus={() => setActiveKeypadField('damaged')}
                      value={damagedInput}
                      onChange={(e) => setDamagedInput(e.target.value)}
                      className={`w-full bg-slate-900 border rounded-lg px-2.5 py-2 font-mono text-sm text-white ${
                        activeKeypadField === 'damaged' ? 'border-sky-500' : 'border-slate-700'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <div className="text-[11px] text-slate-400 mb-1.5 flex items-center justify-between">
                    <span>Offline Numeric Keypad</span>
                    <span className="font-mono text-sky-400">
                      Target: {activeKeypadField === 'received' ? 'Received' : 'Damaged'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => handleKeypadPress(digit)}
                        className="py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono text-sm font-semibold text-white cursor-pointer"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={handleKeypadClear}
                      className="py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-medium text-slate-300 cursor-pointer"
                    >
                      CLR
                    </button>
                    <button
                      type="button"
                      onClick={() => handleKeypadPress('0')}
                      className="py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 font-mono text-sm font-semibold text-white cursor-pointer"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      onClick={handleKeypadBackspace}
                      className="py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 cursor-pointer"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 pt-1 border-t border-slate-800">
                Reconciliation: Dispatched = Received + Damaged + Unexplained Missing
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLocked}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-semibold cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {networkMode === 'offline' ? 'Verify & Queue Offline' : 'Verify & Reconcile Handover'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
