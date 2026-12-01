// src/commands.ts
import { registerUplinkCommand } from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/command-map.ts
var GENERATED_COMMAND_RAIL = {
  "kerbalism.device.set": { replies: true, delayed: true },
  "kerbalism.file.delete": { replies: true, delayed: true },
  "kerbalism.file.send": { replies: true, delayed: true },
  "kerbalism.repair": { replies: true, delayed: true },
  "kerbalism.sample.analyze": { replies: true, delayed: true },
  "kerbalism.sample.dump": { replies: true, delayed: true },
  "kerbalism.sample.moveToLab": { replies: true, delayed: true },
  "kerbalism.script.set": { replies: true, delayed: true }
};
var GENERATED_COMMAND_IDS = [
  "kerbalism.device.set",
  "kerbalism.file.delete",
  "kerbalism.file.send",
  "kerbalism.repair",
  "kerbalism.sample.analyze",
  "kerbalism.sample.dump",
  "kerbalism.sample.moveToLab",
  "kerbalism.script.set"
];

// src/commands.ts
for (const id of GENERATED_COMMAND_IDS) {
  registerUplinkCommand(id, GENERATED_COMMAND_RAIL[id]);
}

// src/isru.ts
import {
  PROVIDER_EXTENSIONS_FIELD,
  registerProviderExtensionShape
} from "@ksp-gonogo/sitrep-sdk";

// src/topics.ts
import {
  registerUplinkTopic,
  registerCollectionTopic,
  registerEnumMembers,
  registerTopicUnits,
  registerTypeUnits
} from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/topic-map.ts
var GENERATED_COLLECTION_TOPIC_IDS = [
  "kerbalism.crew",
  "kerbalism.reliabilityParts"
];

// src/__generated__/units.ts
var GENERATED_TYPE_UNITS = {
  "KerbalismBodyThermal": {
    airAltitudes: "m",
    airTemperatures: "K",
    albedo: "ratio",
    atmosphereDepth: "m",
    bodyFlux: "W/m\xB2",
    flyingAltitudeThreshold: "m",
    ocean: "flag",
    spaceAltitudeThreshold: "m",
    surfaceTemperature: "K"
  },
  "KerbalismCrewEntry": {
    deathClockUt: "ut",
    experienceLevel: "count",
    name: "text",
    rulesAsOfKerbalismUt: "ut",
    trait: "text"
  },
  "KerbalismCrewRule": {
    degenPerSec: "units/s",
    drawFactor: "1",
    factorsNotRead: "text",
    fatalThreshold: "units",
    gainFactor: "1",
    name: "text",
    problem: "units"
  },
  "KerbalismDevice": {
    id: "text",
    name: "text",
    partName: "text",
    status: "text"
  },
  "KerbalismDeviceSetArgs": {
    deviceId: "id",
    on: "flag"
  },
  "KerbalismEditorAction": {
    label: "text",
    sets: "text"
  },
  "KerbalismEditorDevice": {
    actionLabel: "text",
    deployDevice: "text",
    deployOrdinal: "count",
    deployed: "flag",
    device: "text",
    ecRate: "units/s",
    harvestType: "count",
    minPressure: "kPa",
    module: "text",
    ordinal: "count",
    partId: "text",
    researcherAboard: "flag",
    running: "flag",
    scanDataSize: "MB",
    scanType: "count",
    title: "text"
  },
  "KerbalismEditorExperiment": {
    bodies: "text",
    dataSize: "MB",
    ecRate: "units/s",
    fullResultSeconds: "s",
    isSample: "flag",
    ordinal: "count",
    partId: "text",
    situations: "text",
    state: "text",
    title: "text"
  },
  "KerbalismEditorHabitat": {
    partId: "text",
    pressurizable: "flag"
  },
  "KerbalismEditorPlan": {
    antennaInternalDraw: "units/s",
    antennaSendingDraw: "units/s",
    antennasNotRead: "text",
    comfortBonuses: "text",
    crewCapacity: "count",
    crewCount: "count",
    driveFileCapacity: "MB",
    driveFileUnlimited: "flag",
    driveSampleCapacity: "MB",
    driveSampleUnlimited: "flag",
    gravityRingDeployed: "flag",
    hasComms: "flag",
    realAntennasIdleDraw: "units/s",
    realAntennasSendingDrawLeast: "units/s",
    realAntennasSendingDrawMost: "units/s",
    scene: "text"
  },
  "KerbalismEditorProcess": {
    actionLabel: "text",
    module: "text",
    ordinal: "count",
    partId: "text",
    resource: "text",
    running: "flag",
    valveIndex: "count"
  },
  "KerbalismEnvironment": {
    backgroundFlux: "W/m\xB2",
    comfortCallHome: "ratio",
    comfortExercise: "ratio",
    comfortFirmGround: "ratio",
    comfortLivingSpace: "m\xB3",
    comfortNotAlone: "ratio",
    comfortPanorama: "ratio",
    comfortPlants: "ratio",
    homeBody: "text",
    poisoningFactor: "1",
    poisoningThreshold: "ratio",
    pressureFactor: "1",
    starFlux: "W/m\xB2",
    starFluxDistance: "m",
    stefanBoltzmann: "W/m\xB2/K\u2074",
    stressBreakdownRate: "1",
    stressBreakdowns: "flag",
    stressExperienceBonus: "ratio",
    survivalRange: "K",
    survivalTemperature: "K",
    transmitScience: "flag",
    transmitterActiveEcFactor: "1",
    transmitterPassiveEcFactor: "1"
  },
  "KerbalismEva": {
    name: "text",
    radiationRadPerSecond: "rad/s"
  },
  "KerbalismEvaRule": {
    fatalThreshold: "units",
    name: "text",
    problem: "units"
  },
  "KerbalismExperimentBiome": {
    biome: "text",
    scienceMax: "science",
    scienceRemaining: "science"
  },
  "KerbalismExperimentSubject": {
    biomeKind: "text",
    biomeSplit: "flag",
    body: "text",
    scienceMax: "science",
    scienceRemaining: "science",
    situation: "text"
  },
  "KerbalismFeatures": {
    automation: "flag",
    comfort: "flag",
    deploy: "flag",
    habitat: "flag",
    livingSpace: "flag",
    poisoning: "flag",
    pressure: "flag",
    radiation: "flag",
    reliability: "flag",
    science: "flag",
    shielding: "flag",
    spaceWeather: "flag",
    supplies: "flag"
  },
  "KerbalismGreenhouseEntry": {
    active: "flag",
    artificial: "W/m\xB2",
    cropResource: "text",
    ecRateMaxPerSec: "units/s",
    foodRatePerSec: "units/s",
    issue: "text",
    lampEcDrawPerSec: "units/s",
    lightToleranceWm2: "W/m\xB2",
    natural: "W/m\xB2",
    pressureTolerance: "ratio",
    radiationToleranceRadPerSec: "rad/s"
  },
  "KerbalismHabitat": {
    comfort: "ratio",
    evaSafe: "flag",
    livingSpace: "ratio",
    poisoning: "ratio",
    pressure: "ratio",
    pressureKpa: "kPa",
    shielding: "ratio",
    surface: "m\xB2",
    volume: "m\xB3"
  },
  "KerbalismIsruConverterExtension": {
    broken: "flag",
    capacity: "units",
    processToken: "text",
    title: "text",
    valveIndex: "count"
  },
  "KerbalismIsruDrillExtension": {
    ecRate: "units/s",
    harvestType: "text",
    issue: "text",
    sourceMassRemaining: "t",
    sourceMassThreshold: "t"
  },
  "KerbalismLifeSupport": {
    asOfKerbalismUt: "ut",
    rates: "units/s",
    ruleEnvModifiers: "1"
  },
  "KerbalismLogEntry": {
    level: "enum",
    message: "text"
  },
  "KerbalismProcessDef": {
    dumpAlways: "flag",
    dumpValves: "text",
    inputs: "units/s",
    modifiers: "text",
    name: "text",
    outputs: "units/s",
    title: "text"
  },
  "KerbalismProcessEntry": {
    broken: "flag",
    capacity: "units",
    envModifier: "1",
    flightId: "id",
    resource: "text",
    running: "flag",
    title: "text",
    valveIndex: "count"
  },
  "KerbalismProfile": {
    name: "text"
  },
  "KerbalismReliabilityBudget": {
    consumed: "ratio",
    id: "id",
    kind: "enum",
    label: "text",
    limitSeconds: "s",
    usedSeconds: "s"
  },
  "KerbalismReliabilityPart": {
    condition: "enum",
    conditionDetail: "text",
    mtbfSeconds: "s",
    partId: "id",
    quality: "flag",
    redundancyGroup: "text",
    repairLevel: "count",
    repairTrait: "text",
    title: "text"
  },
  "KerbalismReliabilitySummary": {
    brokenPartCount: "count",
    coverage: "enum",
    criticalChance: "ratio",
    incentiveRedundancy: "flag",
    requireRepairKits: "flag",
    safeModeChance: "ratio",
    serviceDuePartCount: "count",
    worstMtbfSeconds: "s"
  },
  "KerbalismRepairCostItem": {
    name: "id",
    quantity: "count"
  },
  "KerbalismRepairOutcome": {
    kitsFrom: "id",
    kitsUsed: "count",
    repaired: "flag"
  },
  "KerbalismRepairPartArgs": {
    crewName: "text",
    partId: "id"
  },
  "KerbalismRequirement": {
    name: "text",
    text: "text",
    value: "1"
  },
  "KerbalismResource": {
    amount: "units",
    capacity: "units",
    rate: "units/s"
  },
  "KerbalismResourceDef": {
    density: "kg/m\xB3",
    displayName: "text",
    flowMode: "text",
    flowModeOrdinal: "enum",
    isSupply: "flag",
    lowThreshold: "ratio"
  },
  "KerbalismRuleDef": {
    breakdown: "flag",
    dangerThreshold: "units",
    degeneration: "units/s",
    fatalThreshold: "units",
    individuality: "1",
    input: "text",
    interval: "s",
    lifetime: "flag",
    modifiers: "text",
    name: "text",
    output: "text",
    rate: "units",
    ratePerSecond: "units/s",
    ratio: "1",
    title: "text",
    variance: "1",
    warningThreshold: "units"
  },
  "KerbalismScienceBreakdownExt": {
    percentCollectedTotal: "ratio",
    scienceCollectedInFlight: "science",
    scienceRemainingTotal: "science",
    timesCompleted: "count"
  },
  "KerbalismScienceExperimentExt": {
    analyze: "flag",
    dataSizeMB: "MB",
    kind: "id",
    sampleMass: "t",
    sampleSlotsTotal: "count",
    sampleSlotsUsed: "count",
    sciencePerMB: "science/MB",
    sendFlagged: "flag",
    storageCapacityMB: "MB",
    storageUsedMB: "MB",
    transmitRateMBps: "MB/s",
    transmitting: "flag"
  },
  "KerbalismScienceInstrumentExt": {
    bodyCoveragePercent: "%",
    dataRateMBps: "MB/s",
    ecRate: "units/s",
    expStatus: "id",
    issue: "text",
    kind: "id",
    powerDisabled: "flag",
    prodFactor: "ratio",
    progressFraction: "ratio",
    remainingSampleMass: "t",
    runningState: "id",
    scanning: "flag",
    sciencePerMB: "science/MB",
    secondsToComplete: "s",
    waitingReason: "text"
  },
  "KerbalismScienceLabExt": {
    analysisRateMBps: "MB/s",
    cleaner: "flag",
    ecRate: "units/s",
    effectiveRateMBps: "MB/s",
    researcher: "text",
    status: "id"
  },
  "KerbalismScript": {
    deviceCount: "count",
    type: "enum"
  },
  "KerbalismScriptSetArgs": {
    deviceId: "id",
    scriptType: "enum",
    state: "flag"
  },
  "KerbalismScriptState": {
    deviceId: "id",
    on: "flag"
  },
  "KerbalismSpaceWeather": {
    blackout: "flag",
    habitatRadiationRadPerSecond: "rad/s",
    inSunlight: "flag",
    innerBelt: "flag",
    magnetosphere: "flag",
    outerBelt: "flag",
    radiationRadPerSecond: "rad/s",
    shieldingAmount: "units",
    shieldingCapacity: "units",
    solarPanelExposure: "ratio",
    stormEjectionSpeed: "m/s",
    stormInProgress: "flag",
    stormIncoming: "flag"
  },
  "KerbalismStarInfo": {
    "direction.x": "1",
    "direction.y": "1",
    "direction.z": "1",
    distance: "m",
    star: "text"
  },
  "KerbalismStormEntry": {
    dist: "m",
    star: "text",
    stormDuration: "s",
    stormState: "count",
    stormTime: "ut",
    targetKind: "enum",
    targetName: "text"
  },
  "KerbalismSubjectActionArgs": {
    subjectId: "id"
  },
  "KerbalismSubjectFlagArgs": {
    flag: "flag",
    subjectId: "id"
  },
  "KerbalismTransmission": {
    dataRate: "bit/s",
    deviceTransmit: "flag",
    ecActive: "units/s",
    ecIdle: "units/s",
    flaggedData: "MB",
    linked: "flag",
    scienceTransmitted: "science",
    target: "text"
  },
  "KerbalismVesselThermal": {
    bodyCrossSection: "m\xB2",
    bodyCrossSectionOrbitAverage: "m\xB2",
    emissivity: "ratio",
    solarCrossSection: "m\xB2",
    surfaceArea: "m\xB2"
  }
};
var GENERATED_TOPIC_UNITS = {
  "kerbalism.crew": {
    deathClockUt: "ut",
    experienceLevel: "count",
    name: "text",
    rulesAsOfKerbalismUt: "ut",
    trait: "text"
  },
  "kerbalism.editorPlan": {
    antennaInternalDraw: "units/s",
    antennaSendingDraw: "units/s",
    antennasNotRead: "text",
    comfortBonuses: "text",
    crewCapacity: "count",
    crewCount: "count",
    driveFileCapacity: "MB",
    driveFileUnlimited: "flag",
    driveSampleCapacity: "MB",
    driveSampleUnlimited: "flag",
    gravityRingDeployed: "flag",
    hasComms: "flag",
    realAntennasIdleDraw: "units/s",
    realAntennasSendingDrawLeast: "units/s",
    realAntennasSendingDrawMost: "units/s",
    scene: "text"
  },
  "kerbalism.eva": {
    name: "text",
    radiationRadPerSecond: "rad/s"
  },
  "kerbalism.features": {
    automation: "flag",
    comfort: "flag",
    deploy: "flag",
    habitat: "flag",
    livingSpace: "flag",
    poisoning: "flag",
    pressure: "flag",
    radiation: "flag",
    reliability: "flag",
    science: "flag",
    shielding: "flag",
    spaceWeather: "flag",
    supplies: "flag"
  },
  "kerbalism.lifesupport": {
    asOfKerbalismUt: "ut",
    rates: "units/s",
    ruleEnvModifiers: "1"
  },
  "kerbalism.profile": {
    name: "text"
  },
  "kerbalism.reliability": {
    brokenPartCount: "count",
    coverage: "enum",
    criticalChance: "ratio",
    incentiveRedundancy: "flag",
    requireRepairKits: "flag",
    safeModeChance: "ratio",
    serviceDuePartCount: "count",
    worstMtbfSeconds: "s"
  },
  "kerbalism.reliabilityParts": {
    condition: "enum",
    conditionDetail: "text",
    mtbfSeconds: "s",
    partId: "id",
    quality: "flag",
    redundancyGroup: "text",
    repairLevel: "count",
    repairTrait: "text",
    title: "text"
  },
  "kerbalism.spaceweather": {
    blackout: "flag",
    habitatRadiationRadPerSecond: "rad/s",
    inSunlight: "flag",
    innerBelt: "flag",
    magnetosphere: "flag",
    outerBelt: "flag",
    radiationRadPerSecond: "rad/s",
    shieldingAmount: "units",
    shieldingCapacity: "units",
    solarPanelExposure: "ratio",
    stormEjectionSpeed: "m/s",
    stormInProgress: "flag",
    stormIncoming: "flag"
  },
  "kerbalism.transmission": {
    dataRate: "bit/s",
    deviceTransmit: "flag",
    ecActive: "units/s",
    ecIdle: "units/s",
    flaggedData: "MB",
    linked: "flag",
    scienceTransmitted: "science",
    target: "text"
  }
};
var GENERATED_TYPE_SHAPES = {
  "KerbalismCrewEntry": {
    rules: "KerbalismCrewRule[]"
  },
  "KerbalismDiagnostics": {
    devices: "KerbalismDevice[]",
    log: "KerbalismLogEntry[]",
    scripts: "KerbalismScript[]"
  },
  "KerbalismEditorDevice": {
    deployActions: "KerbalismEditorAction[]"
  },
  "KerbalismEditorExperiment": {
    actions: "KerbalismEditorAction[]",
    requirements: "KerbalismRequirement[]",
    subjects: "KerbalismExperimentSubject[]"
  },
  "KerbalismEditorPlan": {
    devices: "KerbalismEditorDevice[]",
    experiments: "KerbalismEditorExperiment[]",
    habitats: "KerbalismEditorHabitat[]",
    processes: "KerbalismEditorProcess[]",
    thermal: "KerbalismVesselThermal"
  },
  "KerbalismEnvironment": {
    bodies: "*KerbalismBodyThermal"
  },
  "KerbalismEva": {
    resources: "*KerbalismResource",
    rules: "KerbalismEvaRule[]"
  },
  "KerbalismExperimentSubject": {
    biomes: "KerbalismExperimentBiome[]"
  },
  "KerbalismLifeSupport": {
    greenhouses: "KerbalismGreenhouseEntry[]",
    habitat: "KerbalismHabitat",
    processes: "KerbalismProcessEntry[]"
  },
  "KerbalismProfile": {
    environment: "KerbalismEnvironment",
    processes: "KerbalismProcessDef[]",
    resources: "*KerbalismResourceDef",
    rules: "KerbalismRuleDef[]"
  },
  "KerbalismReliabilityPart": {
    budgets: "KerbalismReliabilityBudget[]",
    repairCost: "KerbalismRepairCostItem[]"
  },
  "KerbalismScript": {
    states: "KerbalismScriptState[]"
  },
  "KerbalismSpaceWeather": {
    stars: "KerbalismStarInfo[]",
    storms: "KerbalismStormEntry[]"
  }
};
var GENERATED_TOPIC_SHAPES = {
  "kerbalism.crew": {
    rules: "KerbalismCrewRule[]"
  },
  "kerbalism.diagnostics": {
    devices: "KerbalismDevice[]",
    log: "KerbalismLogEntry[]",
    scripts: "KerbalismScript[]"
  },
  "kerbalism.editorPlan": {
    devices: "KerbalismEditorDevice[]",
    experiments: "KerbalismEditorExperiment[]",
    habitats: "KerbalismEditorHabitat[]",
    processes: "KerbalismEditorProcess[]",
    thermal: "KerbalismVesselThermal"
  },
  "kerbalism.eva": {
    resources: "*KerbalismResource",
    rules: "KerbalismEvaRule[]"
  },
  "kerbalism.lifesupport": {
    greenhouses: "KerbalismGreenhouseEntry[]",
    habitat: "KerbalismHabitat",
    processes: "KerbalismProcessEntry[]"
  },
  "kerbalism.profile": {
    environment: "KerbalismEnvironment",
    processes: "KerbalismProcessDef[]",
    resources: "*KerbalismResourceDef",
    rules: "KerbalismRuleDef[]"
  },
  "kerbalism.reliabilityParts": {
    budgets: "KerbalismReliabilityBudget[]",
    repairCost: "KerbalismRepairCostItem[]"
  },
  "kerbalism.spaceweather": {
    stars: "KerbalismStarInfo[]",
    storms: "KerbalismStormEntry[]"
  }
};
var GENERATED_TYPE_ENUMS = {
  "KerbalismLogEntry": {
    level: null
  },
  "KerbalismReliabilityBudget": {
    kind: null
  },
  "KerbalismReliabilityPart": {
    condition: null
  },
  "KerbalismReliabilitySummary": {
    coverage: null
  },
  "KerbalismResourceDef": {
    flowModeOrdinal: "KspResourceFlowMode"
  },
  "KerbalismScript": {
    type: null
  },
  "KerbalismScriptSetArgs": {
    scriptType: null
  },
  "KerbalismStormEntry": {
    targetKind: "KerbalismStormTargetKind"
  }
};
var GENERATED_TOPIC_ENUMS = {
  "kerbalism.reliability": {
    coverage: null
  },
  "kerbalism.reliabilityParts": {
    condition: null
  }
};
var GENERATED_TYPE_STATICS = {};
var GENERATED_TOPIC_STATICS = {};
var GENERATED_ENUM_MEMBERS = {
  "KerbalismStormTargetKind": {
    0: "Body",
    1: "Vessel"
  },
  "KspResourceFlowMode": {
    0: "NO_FLOW",
    1: "ALL_VESSEL",
    2: "STAGE_PRIORITY_FLOW",
    3: "STACK_PRIORITY_SEARCH",
    4: "ALL_VESSEL_BALANCE",
    5: "STAGE_PRIORITY_FLOW_BALANCE",
    6: "STAGE_STACK_FLOW",
    7: "STAGE_STACK_FLOW_BALANCE",
    8: "NULL"
  }
};
var GENERATED_CONTRACT_TAGS = {
  topics: {
    "kerbalism.crew": {
      "*.name": { entryKey: true },
      "*.rules.*.name": { entryKey: true }
    },
    "kerbalism.eva": {
      "rules.*.name": { entryKey: true }
    }
  },
  names: {},
  reckonable: [
    { topic: "kerbalism.crew", field: "*.rules.*.problem", basis: "rate-integration", inputs: [{ topic: "", path: "fatalThreshold" }] },
    { topic: "vessel.resources", field: "resources.*.current", basis: "rate-integration", inputs: [{ topic: "kerbalism.lifesupport", path: "rates" }, { topic: "kerbalism.lifesupport", path: "asOfKerbalismUt" }] }
  ]
};

// src/topics.ts
var KERBALISM_AVAILABLE_TOPIC = "kerbalism.available";
var KERBALISM_SPACEWEATHER_TOPIC = "kerbalism.spaceweather";
var KERBALISM_PROFILE_TOPIC = "kerbalism.profile";
var KERBALISM_LIFESUPPORT_TOPIC = "kerbalism.lifesupport";
var KERBALISM_CREW_TOPIC = "kerbalism.crew";
var KERBALISM_TRANSMISSION_TOPIC = "kerbalism.transmission";
var KERBALISM_EVA_TOPIC = "kerbalism.eva";
var KERBALISM_EDITOR_PLAN_TOPIC = "kerbalism.editorPlan";
var KERBALISM_FEATURES_TOPIC = "kerbalism.features";
var KERBALISM_RELIABILITY_TOPIC = "kerbalism.reliability";
var KERBALISM_RELIABILITY_PARTS_TOPIC = "kerbalism.reliabilityParts";
var KERBALISM_DIAGNOSTICS_TOPIC = "kerbalism.diagnostics";
registerUplinkTopic(KERBALISM_AVAILABLE_TOPIC);
registerUplinkTopic(KERBALISM_SPACEWEATHER_TOPIC);
registerUplinkTopic(KERBALISM_PROFILE_TOPIC);
registerUplinkTopic(KERBALISM_LIFESUPPORT_TOPIC);
registerUplinkTopic(KERBALISM_CREW_TOPIC);
registerUplinkTopic(KERBALISM_EVA_TOPIC);
registerUplinkTopic(KERBALISM_EDITOR_PLAN_TOPIC);
registerUplinkTopic(KERBALISM_FEATURES_TOPIC);
registerUplinkTopic(KERBALISM_TRANSMISSION_TOPIC);
registerUplinkTopic(KERBALISM_RELIABILITY_TOPIC);
registerUplinkTopic(KERBALISM_RELIABILITY_PARTS_TOPIC);
registerUplinkTopic(KERBALISM_DIAGNOSTICS_TOPIC);
for (const topic of GENERATED_COLLECTION_TOPIC_IDS) {
  registerCollectionTopic(topic);
}
for (const topic of /* @__PURE__ */ new Set([
  ...Object.keys(GENERATED_TOPIC_UNITS),
  ...Object.keys(GENERATED_TOPIC_SHAPES)
])) {
  registerTopicUnits(
    topic,
    GENERATED_TOPIC_UNITS[topic] ?? {},
    GENERATED_TOPIC_SHAPES[topic] ?? {},
    GENERATED_TOPIC_STATICS[topic] ?? [],
    GENERATED_TOPIC_ENUMS[topic] ?? {}
  );
}
for (const [typeName, units] of Object.entries(GENERATED_TYPE_UNITS)) {
  registerTypeUnits(
    typeName,
    units,
    GENERATED_TYPE_SHAPES[typeName] ?? {},
    GENERATED_TYPE_STATICS[typeName] ?? [],
    GENERATED_TYPE_ENUMS[typeName] ?? {}
  );
}
for (const [enumName, members] of Object.entries(GENERATED_ENUM_MEMBERS)) {
  registerEnumMembers(enumName, members);
}

// src/isru.ts
var KERBALISM_ISRU_PROVIDER_ID = "kerbalism";
var ISRU_DRILLS_TOPIC = "isru.drills";
var ISRU_CONVERTERS_TOPIC = "isru.converters";
registerProviderExtensionShape(
  ISRU_DRILLS_TOPIC,
  KERBALISM_ISRU_PROVIDER_ID,
  "KerbalismIsruDrillExtension"
);
registerProviderExtensionShape(
  ISRU_CONVERTERS_TOPIC,
  KERBALISM_ISRU_PROVIDER_ID,
  "KerbalismIsruConverterExtension"
);
function read(payload) {
  const bag = payload?.[PROVIDER_EXTENSIONS_FIELD];
  if (bag === void 0 || bag === null || typeof bag !== "object") {
    return void 0;
  }
  const namespaced = bag[KERBALISM_ISRU_PROVIDER_ID];
  if (namespaced === null || typeof namespaced !== "object") return void 0;
  return namespaced;
}
function readKerbalismIsruDrillExt(entry) {
  return read(entry);
}
function readKerbalismIsruConverterExt(entry) {
  return read(entry);
}

// src/science.ts
import {
  PROVIDER_EXTENSIONS_FIELD as PROVIDER_EXTENSIONS_FIELD2,
  registerProviderExtensionShape as registerProviderExtensionShape2
} from "@ksp-gonogo/sitrep-sdk";

// src/units.ts
import { registerUnit } from "@ksp-gonogo/sitrep-sdk";
var KERBALISM_UNIT_SYMBOLS = ["MB", "MB/s", "science/MB", "W/m\xB2/K\u2074"];
var BYTE_RUNGS = [
  { from: 8, symbol: "B", per: 8 },
  { from: 8e3, symbol: "kB", per: 8e3 },
  { from: 8e6, symbol: "MB", per: 8e6 },
  { from: 8e9, symbol: "GB", per: 8e9 }
];
var BYTE_RATE_RUNGS = [
  { from: 8, symbol: "B/s", per: 8 },
  { from: 8e3, symbol: "kB/s", per: 8e3 },
  { from: 8e6, symbol: "MB/s", per: 8e6 },
  { from: 8e9, symbol: "GB/s", per: 8e9 }
];
registerUnit({
  symbol: "MB",
  kind: "data",
  dimension: { bit: 1 },
  ratio: 8e6,
  ladder: "bytes",
  rungs: BYTE_RUNGS
});
registerUnit({
  symbol: "MB/s",
  kind: "dataRate",
  dimension: { bit: 1, s: -1 },
  ratio: 8e6,
  ladder: "byteRate",
  rungs: BYTE_RATE_RUNGS
});
registerUnit({
  symbol: "science/MB",
  kind: "scienceDensity",
  dimension: { science: 1, bit: -1 },
  ratio: 1 / 8e6
});
registerUnit({
  symbol: "W/m\xB2/K\u2074",
  kind: "radiantExitancePerTemperature",
  dimension: { kg: 1, s: -3, K: -4 },
  ratio: 1
});

// src/science.ts
var KERBALISM_SCIENCE_PROVIDER_ID = "kerbalism";
var KERBALISM_SCIENCE_VALUE_MODEL = "kerbalism-linear";
var SCIENCE_EXPERIMENTS_TOPIC = "science.experiments";
var SCIENCE_INSTRUMENTS_TOPIC = "science.instruments";
var SCIENCE_LAB_TOPIC = "science.lab";
var SCIENCE_EXPERIMENT_BREAKDOWN_TOPIC = "science.experimentBreakdown";
registerProviderExtensionShape2(
  SCIENCE_EXPERIMENTS_TOPIC,
  KERBALISM_SCIENCE_PROVIDER_ID,
  "KerbalismScienceExperimentExt"
);
registerProviderExtensionShape2(
  SCIENCE_INSTRUMENTS_TOPIC,
  KERBALISM_SCIENCE_PROVIDER_ID,
  "KerbalismScienceInstrumentExt"
);
registerProviderExtensionShape2(
  SCIENCE_LAB_TOPIC,
  KERBALISM_SCIENCE_PROVIDER_ID,
  "KerbalismScienceLabExt"
);
registerProviderExtensionShape2(
  SCIENCE_EXPERIMENT_BREAKDOWN_TOPIC,
  KERBALISM_SCIENCE_PROVIDER_ID,
  "KerbalismScienceBreakdownExt"
);
function read2(payload) {
  const bag = payload?.[PROVIDER_EXTENSIONS_FIELD2];
  if (bag === void 0 || bag === null || typeof bag !== "object") {
    return void 0;
  }
  const namespaced = bag[KERBALISM_SCIENCE_PROVIDER_ID];
  if (namespaced === null || typeof namespaced !== "object") return void 0;
  return namespaced;
}
function readKerbalismScienceExperimentExt(entry) {
  return read2(entry);
}
function readKerbalismScienceInstrumentExt(entry) {
  return read2(entry);
}
function readKerbalismScienceLabExt(entry) {
  return read2(entry);
}
function readKerbalismScienceBreakdownExt(entry) {
  return read2(entry);
}

// src/uplink.ts
import { defineUplinkClient, registerErrorCodes } from "@ksp-gonogo/sitrep-sdk";

// src/__generated__/error-codes.ts
var KERBALISM_ERROR_CODES = [
  {
    id: "kerbalism.continuousScience",
    kind: "refusal",
    refines: "modeUnavailable",
    origin: null,
    sentence: "Kerbalism runs and transmits experiments on its own",
    meaning: "Kerbalism runs and transmits experiments continuously on its own, so a one-shot deploy or transmit has nothing to act on."
  },
  {
    id: "kerbalism.experimentNotSwitched",
    kind: "refusal",
    refines: "modeUnavailable",
    origin: null,
    sentence: "Kerbalism would not switch the experiment just now",
    meaning: "Kerbalism left the experiment as it was: it is broken, its animation is still moving, the same experiment is running elsewhere on the craft, or its fairing is still on."
  },
  {
    id: "kerbalism.scienceNotModelled",
    kind: "refusal",
    refines: "modeUnavailable",
    origin: null,
    sentence: "Kerbalism is not modelling science here",
    meaning: "Kerbalism is not modelling science on this vessel, so there is no file or sample to act on."
  },
  {
    id: "kerbalism.noDriveSpace",
    kind: "refusal",
    refines: "limitReached",
    origin: null,
    sentence: "no drive beside a lab has room for the whole sample",
    meaning: "No drive beside a lab, other than the one holding it, has room for the whole sample."
  },
  {
    id: "kerbalism.driveRefused",
    kind: "refusal",
    refines: "modeUnavailable",
    origin: null,
    sentence: "the Kerbalism drive did not make the change",
    meaning: "A Kerbalism drive was asked to change a file or sample and reported that it had not."
  },
  {
    id: "kerbalism.noSuchCrew",
    kind: "refusal",
    refines: "notFound",
    origin: null,
    sentence: "no crew member aboard has that name",
    meaning: "Nobody aboard the craft answers to the name the repair was given."
  },
  {
    id: "kerbalism.crewNotQualified",
    kind: "refusal",
    refines: "capabilityMismatch",
    origin: null,
    sentence: "that kerbal does not meet Kerbalism's repair specs",
    meaning: "The kerbal lacks the trait or experience level Kerbalism's repair specs ask for, which it raises by one level for a critical failure."
  },
  {
    id: "kerbalism.evaImpossible",
    kind: "refusal",
    refines: "notClearToProceed",
    origin: null,
    sentence: "the crew cannot get out to it yet",
    meaning: "The kerbal cannot get out to the part: the hatch is inside a fairing, which clears once it is jettisoned."
  },
  {
    id: "kerbalism.noKits",
    kind: "refusal",
    refines: "insufficientResource",
    origin: null,
    sentence: "there are not enough repair kits aboard",
    meaning: "The save requires repair kits and the kerbal and the craft's stores hold fewer than the repair takes."
  },
  {
    id: "kerbalism.reliabilityNotModelled",
    kind: "refusal",
    refines: "modeUnavailable",
    origin: null,
    sentence: "Kerbalism is not modelling part failures in this save",
    meaning: "Kerbalism's reliability feature or its MTBF failures are switched off in this save, so no part is breaking."
  },
  {
    id: "kerbalism.nothingToRepair",
    kind: "refusal",
    refines: "notFound",
    origin: null,
    sentence: "no part aboard with that id is broken or due a service",
    meaning: "No reliability module aboard has that id and is broken or due a service."
  },
  {
    id: "kerbalism.craftNotLoaded",
    kind: "refusal",
    refines: "modeUnavailable",
    origin: null,
    sentence: "the craft is not loaded, so Kerbalism cannot switch its devices",
    meaning: "Kerbalism lists and switches devices for a loaded craft only, and this one is not loaded."
  },
  {
    id: "kerbalism.noSuchDevice",
    kind: "refusal",
    refines: "notFound",
    origin: null,
    sentence: "no device or script aboard matches that",
    meaning: "The craft has no visible device with that id, or no event script by that name."
  }
];

// src/uplink.ts
var UPLINK_VERSION = "1.1.0-rc.1";
var KERBALISM = defineUplinkClient({
  id: "kerbalism",
  version: UPLINK_VERSION,
  name: "Kerbalism",
  description: "Adds life support meters for crew status, and new widgets for tracking life support systems and CMEs.",
  tags: GENERATED_CONTRACT_TAGS
});
registerErrorCodes(KERBALISM_ERROR_CODES);

// src/processor.ts
import { deriveReading, observedAt, value as value2 } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOr as magnitudeOr2 } from "@ksp-gonogo/ui-kit";

// src/ecosystem.ts
import {
  KSP_RESOURCE_FLOW_MODE_NAMES,
  KspResourceFlowMode
} from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf, magnitudeOr } from "@ksp-gonogo/ui-kit";
var POOLED_MODES = /* @__PURE__ */ new Set([
  KspResourceFlowMode.ALL_VESSEL,
  KspResourceFlowMode.ALL_VESSEL_BALANCE
]);
function pooledFrom(ordinal) {
  if (ordinal == null) return void 0;
  if (POOLED_MODES.has(ordinal)) return true;
  return KSP_RESOURCE_FLOW_MODE_NAMES.has(ordinal) ? false : void 0;
}
function resourceFacts(profile) {
  const out = /* @__PURE__ */ new Map();
  for (const [name, def] of Object.entries(profile?.resources ?? {})) {
    out.set(name, {
      name,
      displayName: def.displayName || name,
      flowMode: def.flowMode ?? "",
      isSupply: def.isSupply === true,
      pooled: pooledFrom(def.flowModeOrdinal)
    });
  }
  return out;
}
function processesByModifier(profile) {
  const out = /* @__PURE__ */ new Map();
  for (const proc of profile?.processes ?? []) {
    for (const token of proc.modifiers ?? []) out.set(token, proc);
  }
  return out;
}
function buildLedger({
  resource,
  profile,
  lifeSupport,
  crew
}) {
  const byModifier = processesByModifier(profile);
  const terms = [];
  for (const entry of lifeSupport?.processes ?? []) {
    if (entry.broken === true || entry.running !== true) continue;
    const def = entry.resource ? byModifier.get(entry.resource) : void 0;
    if (!def) continue;
    const capacity = magnitudeOr(entry.capacity, 0);
    const perCapacityIn = magnitudeOr(def.inputs?.[resource], Number.NaN);
    const perCapacityOut = magnitudeOr(def.outputs?.[resource], Number.NaN);
    const signed = (Number.isNaN(perCapacityOut) ? 0 : perCapacityOut) - (Number.isNaN(perCapacityIn) ? 0 : perCapacityIn);
    if (signed === 0) continue;
    const envModifier = magnitudeOr(entry.envModifier, 1);
    terms.push({
      name: def.name || entry.title || entry.resource || "process",
      kind: "process",
      flightId: magnitudeOf(entry.flightId) ?? void 0,
      ratePerSecond: signed * capacity * envModifier,
      scale: capacity
    });
  }
  for (const rule of profile?.rules ?? []) {
    const perSecond = magnitudeOr(rule.ratePerSecond, 0);
    if (perSecond === 0) continue;
    const signed = rule.input === resource ? -perSecond : rule.output === resource ? perSecond : 0;
    if (signed === 0) continue;
    const ruleEnvModifier = magnitudeOr(
      rule.name ? lifeSupport?.ruleEnvModifiers?.[rule.name] : void 0,
      1
    );
    terms.push({
      name: rule.name || "rule",
      kind: "rule",
      ratePerSecond: signed * crew * ruleEnvModifier,
      scale: crew
    });
  }
  terms.sort((a, b) => Math.abs(b.ratePerSecond) - Math.abs(a.ratePerSecond));
  const derivedNet = terms.reduce((sum, t) => sum + t.ratePerSecond, 0);
  const reported = lifeSupport?.rates?.[resource];
  const reportedNet = magnitudeOf(reported) ?? void 0;
  return {
    resource,
    terms,
    derivedNet,
    reportedNet,
    residual: reportedNet === void 0 ? void 0 : reportedNet - derivedNet
  };
}
function buildGraph(profile) {
  const nodes = /* @__PURE__ */ new Map();
  const edges = /* @__PURE__ */ new Map();
  const node = (id, label, kind) => {
    if (!nodes.has(id)) nodes.set(id, { id, label, kind });
    if (!edges.has(id)) edges.set(id, /* @__PURE__ */ new Set());
    return id;
  };
  const link = (from, to) => {
    edges.get(from)?.add(to);
  };
  const res = (name) => node(`r:${name}`, name, "resource");
  for (const proc of profile?.processes ?? []) {
    const id = node(`p:${proc.name}`, proc.name || "process", "process");
    for (const name of Object.keys(proc.inputs ?? {})) link(res(name), id);
    for (const name of Object.keys(proc.outputs ?? {})) link(id, res(name));
  }
  for (const rule of profile?.rules ?? []) {
    if (!rule.input && !rule.output) continue;
    const id = node(`u:${rule.name}`, rule.name || "rule", "rule");
    if (rule.input) link(res(rule.input), id);
    if (rule.output) link(id, res(rule.output));
  }
  return { nodes, edges };
}
function stronglyConnected(graph) {
  const index = /* @__PURE__ */ new Map();
  const low = /* @__PURE__ */ new Map();
  const onStack = /* @__PURE__ */ new Set();
  const stack = [];
  const out = [];
  let counter = 0;
  for (const root of graph.nodes.keys()) {
    if (index.has(root)) continue;
    const work = [
      { node: root, next: 0, succ: [...graph.edges.get(root) ?? []] }
    ];
    index.set(root, counter);
    low.set(root, counter);
    counter++;
    stack.push(root);
    onStack.add(root);
    while (work.length > 0) {
      const frame = work[work.length - 1];
      if (frame.next < frame.succ.length) {
        const child = frame.succ[frame.next++];
        if (!index.has(child)) {
          index.set(child, counter);
          low.set(child, counter);
          counter++;
          stack.push(child);
          onStack.add(child);
          work.push({
            node: child,
            next: 0,
            succ: [...graph.edges.get(child) ?? []]
          });
        } else if (onStack.has(child)) {
          low.set(
            frame.node,
            Math.min(low.get(frame.node) ?? 0, index.get(child) ?? 0)
          );
        }
        continue;
      }
      work.pop();
      const parent = work[work.length - 1];
      if (parent) {
        low.set(
          parent.node,
          Math.min(low.get(parent.node) ?? 0, low.get(frame.node) ?? 0)
        );
      }
      if (low.get(frame.node) === index.get(frame.node)) {
        const component = [];
        for (; ; ) {
          const popped = stack.pop();
          if (popped === void 0) break;
          onStack.delete(popped);
          component.push(popped);
          if (popped === frame.node) break;
        }
        out.push(component);
      }
    }
  }
  return out;
}
function closedLoops(profile) {
  const graph = buildGraph(profile);
  return stronglyConnected(graph).filter((c) => c.length > 1).map(
    (c) => c.filter((id) => id.startsWith("r:")).map((id) => id.slice(2)).sort()
  ).filter((c) => c.length > 0).sort((a, b) => b.length - a.length);
}
var DEFAULT_MATERIALITY = 0.05;
function diagnose({
  profile,
  lifeSupport,
  stored,
  capacity = {},
  materiality = DEFAULT_MATERIALITY
}) {
  const net = {};
  for (const [name, rate] of Object.entries(lifeSupport?.rates ?? {})) {
    const perSecond = magnitudeOf(rate);
    if (perSecond !== null) net[name] = perSecond;
  }
  const isShort = (name) => {
    if (net[name] >= 0) return false;
    const amount = stored[name] ?? 0;
    if (amount <= 0) return true;
    const low = profile?.resources?.[name]?.lowThreshold;
    const cap = capacity[name] ?? 0;
    if (low === void 0 || cap <= 0) return false;
    return amount / cap < magnitudeOr(low, Number.NaN);
  };
  const short = new Set(Object.keys(net).filter(isShort));
  const byModifier = processesByModifier(profile);
  const blames = /* @__PURE__ */ new Map();
  for (const resource of short) {
    const gap = Math.abs(net[resource]);
    const set = /* @__PURE__ */ new Set();
    for (const entry of lifeSupport?.processes ?? []) {
      if (entry.broken === true || entry.running !== true) continue;
      const def = entry.resource ? byModifier.get(entry.resource) : void 0;
      const produced = def?.outputs?.[resource];
      if (!def || produced === void 0) continue;
      if (magnitudeOr(produced, 0) * magnitudeOr(entry.capacity, 0) < gap * materiality)
        continue;
      for (const input of Object.keys(def.inputs ?? {})) {
        if (input === resource) continue;
        if (short.has(input) || (stored[input] ?? 0) <= 0) set.add(input);
      }
    }
    blames.set(resource, set);
  }
  const names = [
    .../* @__PURE__ */ new Set([...short, ...[...blames.values()].flatMap((s) => [...s])])
  ];
  const graph = {
    nodes: new Map(
      names.map((n) => [n, { id: n, label: n, kind: "resource" }])
    ),
    edges: new Map(names.map((n) => [n, /* @__PURE__ */ new Set([...blames.get(n) ?? []])]))
  };
  const components = stronglyConnected(graph).map((c) => c.sort());
  const owner = /* @__PURE__ */ new Map();
  components.forEach((c, i) => {
    for (const n of c) owner.set(n, i);
  });
  const out = /* @__PURE__ */ new Map();
  for (const n of names) {
    for (const m of blames.get(n) ?? []) {
      const a = owner.get(n);
      const b = owner.get(m);
      if (a !== void 0 && b !== void 0 && a !== b) {
        if (!out.has(a)) out.set(a, /* @__PURE__ */ new Set());
        out.get(a)?.add(b);
      }
    }
  }
  const reachesMe = /* @__PURE__ */ new Map();
  for (const [a, bs] of out) {
    for (const b of bs) {
      if (!reachesMe.has(b)) reachesMe.set(b, /* @__PURE__ */ new Set());
      reachesMe.get(b)?.add(a);
    }
  }
  const downstreamOf = (i) => {
    const seen = /* @__PURE__ */ new Set();
    const queue = [...reachesMe.get(i) ?? []];
    while (queue.length > 0) {
      const next = queue.pop();
      if (next === void 0 || seen.has(next)) continue;
      seen.add(next);
      queue.push(...reachesMe.get(next) ?? []);
    }
    return seen;
  };
  return components.map((resources, i) => ({
    resources,
    cycle: resources.length > 1,
    role: out.get(i)?.size ? "downstream" : "root",
    net: Object.fromEntries(resources.map((r) => [r, net[r] ?? 0])),
    blockedBy: [
      ...new Set(
        resources.flatMap(
          (r) => [...blames.get(r) ?? []].filter((m) => owner.get(m) !== i)
        )
      )
    ].sort(),
    explains: [...downstreamOf(i)].flatMap((j) => components[j]).sort()
  })).sort((a, b) => {
    if (a.role !== b.role) return a.role === "root" ? -1 : 1;
    return b.explains.length - a.explains.length;
  });
}
function summarise({
  profile,
  lifeSupport,
  stored,
  capacity,
  crew,
  levelsRead = true,
  crossings
}) {
  const facts = resourceFacts(profile);
  const groups = levelsRead ? diagnose({ profile, lifeSupport, stored, capacity }) : [];
  const loops = closedLoops(profile);
  const roleOf = /* @__PURE__ */ new Map();
  for (const group of groups) {
    for (const name of group.resources) roleOf.set(name, group);
  }
  const loopOf = /* @__PURE__ */ new Map();
  for (const loop of loops) {
    for (const name of loop) if (!loopOf.has(name)) loopOf.set(name, loop);
  }
  const displayNameOf = (name) => facts.get(name)?.displayName ?? name;
  const row = (f) => {
    const amount = stored[f.name] ?? 0;
    const cap = capacity[f.name] ?? 0;
    const reported = lifeSupport?.rates?.[f.name];
    const group = roleOf.get(f.name);
    const low = profile?.resources?.[f.name]?.lowThreshold;
    const lowMagnitude = low === void 0 ? void 0 : magnitudeOr(low, Number.NaN);
    return {
      name: f.name,
      displayName: f.displayName,
      amount,
      capacity: cap,
      fraction: cap > 0 ? amount / cap : null,
      ratePerSecond: magnitudeOf(reported),
      crossing: crossings?.[f.name] ?? null,
      isSupply: f.isSupply,
      pooled: f.pooled,
      closed: loopOf.has(f.name),
      loop: loopOf.get(f.name) ?? null,
      role: group?.role ?? null,
      blockedBy: group?.role === "downstream" ? group.blockedBy.map(displayNameOf) : [],
      explains: group?.role === "root" ? group.explains.map(displayNameOf) : [],
      belowLowThreshold: lowMagnitude === void 0 || Number.isNaN(lowMagnitude) || cap <= 0 ? void 0 : amount / cap < lowMagnitude
    };
  };
  const floorUt = (r) => r.crossing?.boundary === "floor" ? r.crossing.atUt : Number.POSITIVE_INFINITY;
  const ROLE_ORDER = { root: 0, downstream: 1 };
  const order = (a, b) => {
    const ra = a.role ? ROLE_ORDER[a.role] : 2;
    const rb = b.role ? ROLE_ORDER[b.role] : 2;
    if (ra !== rb) return ra - rb;
    const ta = floorUt(a);
    const tb = floorUt(b);
    if (ta !== tb) return ta - tb;
    return a.name.localeCompare(b.name);
  };
  const rows = [...facts.values()].map(row);
  return {
    causes: rows.filter((r) => r.role === "root").sort(order),
    supplies: rows.filter((r) => r.isSupply).sort(order),
    other: rows.filter((r) => !r.isSupply).sort(order),
    wear: wearRows({ profile, lifeSupport, stored, capacity, crew, crossings })
  };
}
function wearDrains({
  profile,
  lifeSupport
}) {
  const byModifier = processesByModifier(profile);
  const out = [];
  for (const entry of lifeSupport?.processes ?? []) {
    if (entry.broken === true || entry.running !== true) continue;
    const def = entry.resource ? byModifier.get(entry.resource) : void 0;
    if (!def) continue;
    for (const [name, perCapacity] of Object.entries(def.inputs ?? {})) {
      if (!name.startsWith("_") || name === entry.resource) continue;
      const perCapacityIn = magnitudeOf(perCapacity);
      const processCapacity = magnitudeOf(entry.capacity);
      const drain = perCapacityIn === null || processCapacity === null ? null : perCapacityIn * processCapacity;
      out.push({
        name,
        process: def.name || entry.title || name,
        drainPerSecond: drain !== null && Number.isFinite(drain) ? drain : null
      });
    }
  }
  return out;
}
function wearRates({
  profile,
  lifeSupport
}) {
  const rates = {};
  for (const { name, drainPerSecond } of wearDrains({ profile, lifeSupport })) {
    if (drainPerSecond === null || !(drainPerSecond > 0)) continue;
    rates[name] = (rates[name] ?? 0) - drainPerSecond;
  }
  return rates;
}
function wearRows({
  profile,
  lifeSupport,
  stored,
  capacity,
  crossings
}) {
  const out = wearDrains({ profile, lifeSupport }).map(
    ({ name, process, drainPerSecond }) => {
      const amount = stored[name] ?? 0;
      const cap = capacity[name] ?? 0;
      return {
        name,
        process,
        amount,
        capacity: cap,
        fraction: cap > 0 ? amount / cap : null,
        drainPerSecond,
        crossing: crossings?.[name] ?? null
      };
    }
  );
  const floorUt = (w) => w.crossing?.boundary === "floor" ? w.crossing.atUt : Number.POSITIVE_INFINITY;
  return out.sort((a, b) => floorUt(a) - floorUt(b));
}

// src/levelTrend.ts
var TREND_WINDOW_SECONDS = 120;
var TREND_MIN_SAMPLES = 4;
var TREND_MIN_SPAN_SECONDS = 30;
var MIN_CHANGE_OF_CAPACITY = 1e-3;
var NOISE_SIGMAS = 3;
function significant(change, capacity, sigma) {
  return Math.abs(change) > NOISE_SIGMAS * sigma && Math.abs(change) > MIN_CHANGE_OF_CAPACITY * capacity;
}
var LevelHistory = class {
  byName = /* @__PURE__ */ new Map();
  newestUt = Number.NEGATIVE_INFINITY;
  vesselId;
  /**
   * Names the vessel the next levels are of. A different vessel than the last
   * one named (a switch, or a load into another craft) starts the history over
   * and returns true; an absent id changes nothing.
   */
  follow(vesselId) {
    if (vesselId === void 0 || vesselId === this.vesselId) return false;
    const switched = this.vesselId !== void 0;
    this.vesselId = vesselId;
    if (switched) this.reset();
    return switched;
  }
  /**
   * Adds the levels observed at `ut`. Seeing the same observation again adds
   * nothing, and one from earlier than the newest (a recording scrubbed
   * backwards) starts the history over.
   */
  record(ut, amounts) {
    if (!Number.isFinite(ut)) return;
    if (ut === this.newestUt) return;
    if (ut < this.newestUt) this.byName.clear();
    this.newestUt = ut;
    for (const [name, amount] of Object.entries(amounts)) {
      if (!Number.isFinite(amount)) continue;
      const samples = this.byName.get(name) ?? [];
      samples.push({ ut, amount });
      while (samples.length > 0 && samples[0].ut < ut - TREND_WINDOW_SECONDS) {
        samples.shift();
      }
      this.byName.set(name, samples);
    }
  }
  reset() {
    this.byName.clear();
    this.newestUt = Number.NEGATIVE_INFINITY;
  }
  trend(name, capacity) {
    const samples = this.byName.get(name) ?? [];
    const first = samples[0];
    const last = samples[samples.length - 1];
    if (samples.length < TREND_MIN_SAMPLES || last.ut - first.ut < TREND_MIN_SPAN_SECONDS) {
      return { kind: "unknown" };
    }
    const n = samples.length;
    const meanUt = samples.reduce((sum, s) => sum + s.ut, 0) / n;
    const meanAmount = samples.reduce((sum, s) => sum + s.amount, 0) / n;
    let covariance = 0;
    let variance = 0;
    for (const s of samples) {
      covariance += (s.ut - meanUt) * (s.amount - meanAmount);
      variance += (s.ut - meanUt) ** 2;
    }
    const perSecond = covariance / variance;
    const intercept = meanAmount - perSecond * meanUt;
    const residual = samples.reduce(
      (sum, s) => sum + (s.amount - (intercept + perSecond * s.ut)) ** 2,
      0
    );
    const sigma = Math.sqrt(residual / Math.max(1, n - 2));
    const spanSeconds = last.ut - first.ut;
    if (!significant(perSecond * spanSeconds, capacity, sigma)) {
      return { kind: "steady", spanSeconds };
    }
    return {
      kind: perSecond < 0 ? "falling" : "rising",
      perSecond,
      spanSeconds
    };
  }
};
function reconcileCrossing(crossing, trend, level) {
  if (trend.kind === "unknown") return crossing;
  if (trend.kind === "steady") {
    if (crossing === null) return null;
    const distance2 = crossing.boundary === "floor" ? level.current : level.capacity - level.current;
    const seconds2 = crossing.atUt - level.ut;
    if (seconds2 <= 0) return null;
    const expected = distance2 / seconds2 * trend.spanSeconds;
    return expected > MIN_CHANGE_OF_CAPACITY * level.capacity ? null : crossing;
  }
  const boundary = trend.kind === "falling" ? "floor" : "ceiling";
  if (crossing?.boundary === boundary) return crossing;
  const distance = boundary === "floor" ? level.current : level.capacity - level.current;
  return {
    boundary,
    atUt: level.ut + distance / Math.abs(trend.perSecond)
  };
}

// src/rateHold.ts
var GLITCH_RATIO = 0.05;
var GLITCH_HOLD_SECONDS = 30;
var RateHold = class {
  byName = /* @__PURE__ */ new Map();
  newestUt = Number.NEGATIVE_INFINITY;
  filter(ut, rates) {
    if (!Number.isFinite(ut)) return { ...rates };
    if (ut < this.newestUt) this.byName.clear();
    this.newestUt = ut;
    const out = {};
    for (const [name, rate] of Object.entries(rates)) {
      const held = this.byName.get(name);
      const stray = held !== void 0 && rate !== 0 && held.rate !== 0 && Math.sign(rate) !== Math.sign(held.rate) && Math.abs(rate) < GLITCH_RATIO * Math.abs(held.rate) && ut - held.confirmedUt <= GLITCH_HOLD_SECONDS;
      if (stray) {
        out[name] = held.rate;
        continue;
      }
      this.byName.set(name, { rate, confirmedUt: ut });
      out[name] = rate;
    }
    return out;
  }
  reset() {
    this.byName.clear();
    this.newestUt = Number.NEGATIVE_INFINITY;
  }
};

// src/resourceReckoning.ts
import { value } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf2 } from "@ksp-gonogo/ui-kit";

// src/shadowHorizon.ts
import {
  bodyAtIndex,
  buildElements,
  deriveCelestialFacts,
  poseAtIndex,
  propagateVesselOrbit,
  systemPosesAt
} from "@ksp-gonogo/sitrep-sdk";
var SAMPLES_PER_REVOLUTION = 720;
var BISECTION_STEPS = 40;
function inShadow(position, sunward, radius) {
  const along = position[0] * sunward[0] + position[1] * sunward[1] + position[2] * sunward[2];
  if (along >= 0) return false;
  const px = position[0] - along * sunward[0];
  const py = position[1] - along * sunward[1];
  const pz = position[2] - along * sunward[2];
  return Math.hypot(px, py, pz) < radius;
}
function nextLightChange(orbit, bodies, anchorUt) {
  if (orbit == null || bodies?.bodies == null) return null;
  const facts = deriveCelestialFacts(bodies.bodies);
  const body = bodyAtIndex(facts, orbit.referenceBodyIndex);
  const radius = body?.radius;
  if (body == null || radius == null || !(radius > 0)) return null;
  const pose = poseAtIndex(
    systemPosesAt(facts, anchorUt, null),
    orbit.referenceBodyIndex
  );
  if (pose?.position == null || pose.currency === "withdrawn") return null;
  const [bx, by, bz] = pose.position;
  const distance = Math.hypot(bx, by, bz);
  if (!(distance > 0)) return null;
  const sunward = [-bx / distance, -by / distance, -bz / distance];
  const elements = buildElements(orbit);
  const { sma, ecc, mu } = elements;
  if (![sma, ecc, mu].every(Number.isFinite) || ecc >= 1 || sma <= 0) {
    return null;
  }
  if (sma * (1 - ecc) <= radius) return null;
  const period = 2 * Math.PI * Math.sqrt(sma * sma * sma / mu);
  if (!(period > 0)) return null;
  const shadowedAt = (ut) => {
    const state = propagateVesselOrbit(orbit, ut);
    return state === null ? null : inShadow(state.position, sunward, radius);
  };
  const start = shadowedAt(anchorUt);
  if (start === null) return null;
  const step2 = period / SAMPLES_PER_REVOLUTION;
  for (let i = 1; i <= SAMPLES_PER_REVOLUTION; i++) {
    const ut = anchorUt + i * step2;
    const here = shadowedAt(ut);
    if (here === null) return null;
    if (here === start) continue;
    let lo = ut - step2;
    let hi = ut;
    for (let n = 0; n < BISECTION_STEPS; n++) {
      const mid = (lo + hi) / 2;
      if (shadowedAt(mid) === start) lo = mid;
      else hi = mid;
    }
    return { seconds: hi - anchorUt, enters: start ? "sunlight" : "shadow" };
  }
  return null;
}

// src/resourceReckoning.ts
var RESOURCE_RATE_HORIZON_SECONDS = 1200;
function runningProcesses(lifeSupport, profile) {
  const byModifier = processesByModifier(profile);
  const out = [];
  for (const entry of lifeSupport.processes ?? []) {
    if (entry.broken === true || entry.running !== true) continue;
    const def = entry.resource ? byModifier.get(entry.resource) : void 0;
    const capacity = magnitudeOf2(entry.capacity);
    if (!def || capacity === null || capacity <= 0) continue;
    const scale = capacity * (magnitudeOf2(entry.envModifier) ?? 1);
    const contribution = /* @__PURE__ */ new Map();
    for (const [name, rate] of Object.entries(def.outputs ?? {})) {
      contribution.set(name, (magnitudeOf2(rate) ?? 0) * scale);
    }
    for (const [name, rate] of Object.entries(def.inputs ?? {})) {
      contribution.set(
        name,
        (contribution.get(name) ?? 0) - (magnitudeOf2(rate) ?? 0) * scale
      );
    }
    out.push({ inputs: new Set(Object.keys(def.inputs ?? {})), contribution });
  }
  return out;
}
function levelAt(current2, segments, ut) {
  let level = current2;
  segments.forEach((segment, i) => {
    const end = Math.min(ut, segments[i + 1]?.fromUt ?? ut);
    if (end > segment.fromUt)
      level += segment.perSecond * (end - segment.fromUt);
  });
  return level;
}
function firstCrossing(current2, capacity, segments) {
  let level = current2;
  for (let i = 0; i < segments.length; i++) {
    const { fromUt, perSecond } = segments[i];
    const duration = (segments[i + 1]?.fromUt ?? Number.POSITIVE_INFINITY) - fromUt;
    if (perSecond < 0 && level + perSecond * duration <= 0) {
      return { atUt: fromUt + level / -perSecond, boundary: "floor" };
    }
    if (perSecond > 0 && level + perSecond * duration >= capacity) {
      return {
        atUt: fromUt + (capacity - level) / perSecond,
        boundary: "ceiling"
      };
    }
    level += perSecond * duration;
  }
  return null;
}
function movingLevels(observed, lifeSupport, rates, profile, asOfUt) {
  const tracked = /* @__PURE__ */ new Map();
  const measured = /* @__PURE__ */ new Map();
  for (const name of Object.keys(rates).sort()) {
    const amount = observed.resources[name];
    const perSecond = magnitudeOf2(rates[name]);
    if (!amount || perSecond === null) continue;
    const current2 = magnitudeOf2(amount.current);
    const capacity = magnitudeOf2(amount.max);
    if (current2 === null || capacity === null) continue;
    measured.set(name, perSecond);
    tracked.set(name, {
      current: current2,
      capacity,
      segments: [{ fromUt: asOfUt, perSecond }]
    });
  }
  const running = runningProcesses(lifeSupport, profile);
  const alive = new Set(running);
  const rate = new Map(measured);
  while (alive.size > 0) {
    let stopsAt = Number.POSITIVE_INFINITY;
    let emptied = null;
    for (const [name, level] of tracked) {
      if (level.current <= 0 || !running.some((p) => alive.has(p) && p.inputs.has(name))) {
        continue;
      }
      const crossing = firstCrossing(
        level.current,
        level.capacity,
        level.segments
      );
      if (crossing?.boundary === "floor" && crossing.atUt < stopsAt) {
        stopsAt = crossing.atUt;
        emptied = name;
      }
    }
    if (emptied === null) break;
    for (const process of running) {
      if (!alive.has(process) || !process.inputs.has(emptied)) continue;
      alive.delete(process);
      for (const [name, contributed] of process.contribution) {
        const level = tracked.get(name);
        if (!level) continue;
        const next = (rate.get(name) ?? 0) - contributed;
        rate.set(name, next);
        const last = level.segments[level.segments.length - 1];
        if (last.fromUt === stopsAt) {
          level.segments[level.segments.length - 1] = {
            fromUt: stopsAt,
            perSecond: next
          };
        } else {
          level.segments.push({ fromUt: stopsAt, perSecond: next });
        }
      }
    }
  }
  const moving = [];
  for (const [name, level] of tracked) {
    if (level.segments.every((segment) => segment.perSecond === 0)) continue;
    const crossing = firstCrossing(
      level.current,
      level.capacity,
      level.segments
    );
    const lastRate = level.segments[level.segments.length - 1].perSecond;
    moving.push({
      name,
      current: level.current,
      capacity: level.capacity,
      segments: level.segments,
      boundary: crossing?.boundary ?? (lastRate < 0 ? "floor" : "ceiling"),
      crossesAtUt: crossing?.atUt ?? Number.POSITIVE_INFINITY
    });
  }
  return moving;
}
function ratesWithWear(lifeSupport, profile) {
  const wear = wearRates({ profile, lifeSupport });
  const names = Object.keys(wear);
  if (lifeSupport.rates == null && names.length === 0) return null;
  const merged = {};
  for (const name of names) merged[name] = value("units/s", wear[name]);
  return { ...merged, ...lifeSupport.rates };
}
function resourceBoundaryCrossings(observed, lifeSupport, profile) {
  if (observed == null || lifeSupport == null) return [];
  const rates = ratesWithWear(lifeSupport, profile);
  if (rates === null) return [];
  const asOfUt = magnitudeOf2(lifeSupport.asOfKerbalismUt);
  if (asOfUt === null) return [];
  return movingLevels(observed, lifeSupport, rates, profile, asOfUt).filter(({ crossesAtUt }) => Number.isFinite(crossesAtUt)).map(({ name, boundary, crossesAtUt }) => ({
    resource: name,
    boundary,
    atUt: value("ut", crossesAtUt)
  }));
}
var FLAT_HORIZON = { seconds: RESOURCE_RATE_HORIZON_SECONDS };
function rateHorizon(orbit, bodies, asOfUt) {
  const change = nextLightChange(orbit, bodies, asOfUt);
  return change === null ? FLAT_HORIZON : { seconds: change.seconds, enters: change.enters };
}
function intervalOrDecline(asOfUt, reckonUt, horizon) {
  const elapsed = reckonUt - asOfUt;
  if (!Number.isFinite(elapsed)) {
    return {
      reason: "model-inapplicable",
      note: "reckon time is not a number"
    };
  }
  if (elapsed <= 0) {
    return {
      reason: "model-inapplicable",
      note: "no interval since Kerbalism last evaluated"
    };
  }
  if (elapsed > horizon.seconds) {
    return {
      reason: "beyond-horizon",
      input: "@kerbalism.lifesupport#rates",
      note: horizon.enters === void 0 ? `rates measured ${Math.round(elapsed)} seconds ago` : `rates measured ${Math.round(elapsed)} seconds ago, before the craft enters ${horizon.enters}`
    };
  }
  return elapsed;
}
function reckonResourceLevels(observed, lifeSupport, reckonUt, profile, orbit, bodies) {
  if (observed == null) {
    return {
      declined: {
        reason: "model-inapplicable",
        note: "no resource levels observed"
      }
    };
  }
  if (lifeSupport == null) {
    return {
      declined: {
        reason: "input-absent",
        input: "@kerbalism.lifesupport",
        note: "no Kerbalism rates for this craft"
      }
    };
  }
  const rates = ratesWithWear(lifeSupport, profile);
  if (rates === null) {
    return {
      declined: {
        reason: "input-absent",
        input: "@kerbalism.lifesupport#rates"
      }
    };
  }
  const asOfUt = magnitudeOf2(lifeSupport.asOfKerbalismUt);
  if (asOfUt === null) {
    return {
      declined: {
        reason: "input-absent",
        input: "@kerbalism.lifesupport#asOfUt",
        note: "Kerbalism evaluation time unreadable"
      }
    };
  }
  const elapsed = intervalOrDecline(
    asOfUt,
    reckonUt,
    rateHorizon(orbit, bodies, asOfUt)
  );
  if (typeof elapsed !== "number") return { declined: elapsed };
  const rated = movingLevels(observed, lifeSupport, rates, profile, asOfUt);
  if (rated.length === 0) {
    return {
      declined: {
        reason: "model-inapplicable",
        note: "no resource aboard is changing"
      }
    };
  }
  const moving = rated.filter((level) => reckonUt < level.crossesAtUt);
  if (moving.length === 0) {
    const last = rated.reduce(
      (a, b) => a.crossesAtUt >= b.crossesAtUt ? a : b
    );
    return {
      declined: {
        reason: "beyond-horizon",
        input: "@kerbalism.lifesupport#rates",
        note: `${last.name} ${last.boundary === "floor" ? "empty" : "full"} at UT ${Math.round(last.crossesAtUt)}`
      }
    };
  }
  const modelled = [
    { path: "", basis: "rate-integration" },
    ...moving.map(({ name }) => ({
      path: `resources.${name}.current`,
      basis: "rate-integration"
    }))
  ];
  return {
    modelled,
    reckon: (at) => {
      const resources = { ...observed.resources };
      for (const { name, current: current2, segments, crossesAtUt } of moving) {
        if (at >= crossesAtUt) continue;
        resources[name] = {
          ...observed.resources[name],
          current: value("units", levelAt(current2, segments, at))
        };
      }
      return { ...observed, resources };
    }
  };
}
function readingValue(reading) {
  return reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
}
KERBALISM.registerReckoner("vessel.resources", {
  deps: [
    KERBALISM_LIFESUPPORT_TOPIC,
    { reading: KERBALISM_PROFILE_TOPIC },
    { reading: "vessel.orbit" },
    { reading: "trackingStation.bodies" }
  ],
  reckon: (point, [lifeSupportPoint, profile, orbit, bodies], { reckonUt }) => reckonResourceLevels(
    point.payload,
    lifeSupportPoint?.payload,
    reckonUt,
    profile.state === "observed" || profile.state === "held" ? profile.value : void 0,
    readingValue(orbit),
    readingValue(bodies)
  )
});

// src/processor.ts
var levelHistory = new LevelHistory();
var rateHold = new RateHold();
function withHeldRates(lifeSupport) {
  const rates = lifeSupport?.rates;
  const asOfUt = lifeSupport?.asOfKerbalismUt?.magnitude;
  if (!lifeSupport || !rates || asOfUt === void 0) return lifeSupport;
  const measured = {};
  for (const [name, rate] of Object.entries(rates)) {
    if (rate != null) measured[name] = rate.magnitude;
  }
  const held = rateHold.filter(asOfUt, measured);
  const heldRates = { ...rates };
  for (const [name, rate] of Object.entries(held)) {
    if (rate !== measured[name]) heldRates[name] = value2("units/s", rate);
  }
  return { ...lifeSupport, rates: heldRates };
}
var SHIP_SYSTEMS = KERBALISM.registerProcessor({
  id: "ship-systems",
  deps: [
    "kerbalism.profile",
    "kerbalism.lifesupport",
    // A READING, not the payload. Every figure this derivation produces is a
    // function of the resource levels, so whether those levels are current is
    // part of the answer rather than a detail a consumer can look up
    // separately. It also carries the observation's own UT.
    { reading: "vessel.resources" },
    "vessel.crew",
    // Which craft the levels are of, so the history of one is never fitted into another's.
    "vessel.identity"
  ],
  compute: ([
    profileTopic,
    lifeSupportTopic,
    resourcesReading,
    crew,
    identity
  ]) => {
    const profile = profileTopic ?? void 0;
    const lifeSupport = lifeSupportTopic ?? void 0;
    if (levelHistory.follow(identity?.vesselId ?? void 0)) rateHold.reset();
    const resources = resourcesReading.state === "observed" || resourcesReading.state === "held" ? resourcesReading.value : void 0;
    const observedAtUt = observedAt(resourcesReading);
    const stored = {};
    const capacity = {};
    const levels = resources?.resources ?? {};
    for (const [name, amount] of Object.entries(levels)) {
      stored[name] = magnitudeOr2(amount.current, 0);
      capacity[name] = magnitudeOr2(amount.max, 0);
    }
    const crewCount = magnitudeOr2(crew?.count, 0);
    const moved = movedLevels(resourcesReading);
    const crossings = {};
    for (const c of resourceBoundaryCrossings(
      resources ?? null,
      withHeldRates(lifeSupport),
      profile
    )) {
      crossings[c.resource] = {
        boundary: c.boundary,
        atUt: c.atUt.magnitude
      };
    }
    if (observedAtUt !== void 0) {
      levelHistory.record(observedAtUt.magnitude, stored);
      for (const [name, level] of Object.entries(stored)) {
        if (lifeSupport?.rates?.[name] === void 0) continue;
        const reconciled = reconcileCrossing(
          crossings[name] ?? null,
          levelHistory.trend(name, capacity[name] ?? 0),
          {
            current: level,
            capacity: capacity[name] ?? 0,
            ut: observedAtUt.magnitude
          }
        );
        if (reconciled === null) delete crossings[name];
        else crossings[name] = reconciled;
      }
    }
    const figures = deriveReading(
      resourcesReading,
      (observed) => levelFigures(observed, () => true),
      (modelled) => moved.size === 0 ? void 0 : levelFigures(modelled, (name) => moved.has(name))
    );
    return {
      summary: summarise({
        profile,
        lifeSupport,
        stored,
        capacity,
        crew: crewCount,
        levelsRead: resources !== void 0,
        crossings
      }),
      profile,
      lifeSupport,
      crew: crewCount,
      levels: {
        state: resourcesReading.state,
        asOfUt: observedAtUt
      },
      figures
    };
  }
});
function movedLevels(reading) {
  const moved = /* @__PURE__ */ new Set();
  if (reading.state !== "observed" && reading.state !== "held") return moved;
  if (reading.reckoning.status !== "available") return moved;
  for (const { path } of reading.reckoning.modelled) {
    const match = /^resources\.(.+)\.current$/.exec(path);
    if (match?.[1] !== void 0) moved.add(match[1]);
  }
  return moved;
}
function levelFigures(payload, include) {
  const figures = {};
  for (const [name, amount] of Object.entries(payload.resources ?? {})) {
    if (!include(name)) continue;
    figures[name] = { amount: magnitudeOr2(amount.current, 0) };
  }
  return figures;
}

// src/amounts.ts
function fmtAmt(n) {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n);
  if (Math.abs(n - rounded) < 0.05 && !(rounded === 0 && n !== 0)) {
    return String(rounded);
  }
  return Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2);
}

// src/ShipSystems/index.tsx
import {
  AugmentSlot,
  combineReadings,
  registerComponent,
  useProcessor,
  useTelemetry as useTelemetry3,
  useUtNow,
  VesselType,
  value as value5
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge4,
  Card,
  Cluster as Cluster5,
  Disclosure,
  DivergingBar,
  Divider,
  EmptyState as EmptyState2,
  Grid,
  HeldFigure,
  heldMarking,
  Meter as Meter2,
  MeterStack as MeterStack2,
  ModelledAlongside,
  magnitudeOf as magnitudeOf6,
  magnitudeOr as magnitudeOr3,
  modelledBeyondReceived,
  Notice,
  NULL_DISPLAY as NULL_DISPLAY3,
  Panel,
  Section as Section2,
  Stack as Stack5,
  speakQuantity,
  standsApart,
  Text as Text5,
  Unit as Unit3,
  writtenAs
} from "@ksp-gonogo/ui-kit";
import { createContext, useContext, useMemo as useMemo2 } from "react";

// src/ShipSystems/GreenhouseSection.tsx
import { registerAugment } from "@ksp-gonogo/sitrep-sdk";
import {
  Badge,
  Cluster,
  kspCalendar,
  NULL_DISPLAY,
  Section,
  Stack,
  Text
} from "@ksp-gonogo/ui-kit";
import { jsx, jsxs } from "react/jsx-runtime";
function fmtWm2(n) {
  return n === null ? NULL_DISPLAY : `${Math.round(n)} W/m\xB2`;
}
function fmtRatePerDay(perSec) {
  if (perSec === null) return NULL_DISPLAY;
  if (perSec <= 0) return "0/day";
  const perDay = perSec * kspCalendar().day;
  return `${perDay >= 10 ? perDay.toFixed(0) : perDay.toFixed(2)}/day`;
}
function greenhouseTone(g, tooHigh) {
  if (!g.active) return void 0;
  return g.issue.length > 0 || tooHigh ? "warn" : void 0;
}
function greenhouseStateLabel(g, tooHigh) {
  if (!g.active) return "Off";
  if (tooHigh) return "Halted";
  return g.issue.length > 0 ? "Blocked" : "Growing";
}
function radiationTooHigh(g, ambientRadiationRadPerSecond) {
  return g.radiationToleranceRadPerSec > 0 && ambientRadiationRadPerSecond > g.radiationToleranceRadPerSec;
}
function GreenhouseEntryRow({
  g,
  titlePrefix,
  ambientRadiationRadPerSecond,
  held
}) {
  const blocked = g.active && g.issue.length > 0;
  const tooHigh = radiationTooHigh(g, ambientRadiationRadPerSecond);
  return /* @__PURE__ */ jsxs(Section, { children: [
    /* @__PURE__ */ jsxs(Cluster, { justify: "between", children: [
      /* @__PURE__ */ jsx(Text, { level: "muted", size: "xs", children: titlePrefix.toUpperCase() }),
      /* @__PURE__ */ jsxs(Cluster, { justify: "end", wrap: true, children: [
        tooHigh && // `warning`, not `critical`: recoverable once the storm passes,
        // the same rung the host widget's Degraded status uses for it
        // (see this file's doc comments).
        /* @__PURE__ */ jsx(Badge, { role: "status", "aria-live": "polite", tone: "warn", size: "sm", children: "Radiation too high" }),
        held ? /* @__PURE__ */ jsx(Badge, { role: "status", "aria-live": "polite", tone: "info", size: "sm", children: "held" }) : /* @__PURE__ */ jsx(
          Badge,
          {
            role: "status",
            "aria-live": "polite",
            tone: greenhouseTone(g, tooHigh),
            size: "sm",
            children: greenhouseStateLabel(g, tooHigh)
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ jsxs(Text, { level: held ? "muted" : void 0, size: "xs", children: [
      held ? "At last contact: " : "",
      "Natural ",
      fmtWm2(g.natural),
      " \xB7 Artificial ",
      fmtWm2(g.artificial),
      " \xB7 Rate",
      " ",
      fmtRatePerDay(g.foodRatePerSec)
    ] }),
    blocked && /* @__PURE__ */ jsx(Text, { tone: "warn", size: "xs", children: g.issue })
  ] });
}
function GreenhouseSection({
  greenhouses,
  ambientRadiationRadPerSecond,
  held
}) {
  if (greenhouses.length === 0) return null;
  if (greenhouses.length === 1) {
    return /* @__PURE__ */ jsx(Stack, { children: /* @__PURE__ */ jsx(
      GreenhouseEntryRow,
      {
        g: greenhouses[0],
        titlePrefix: "Greenhouse",
        ambientRadiationRadPerSecond,
        held
      }
    ) });
  }
  return /* @__PURE__ */ jsxs(Stack, { children: [
    /* @__PURE__ */ jsx(Text, { level: "muted", size: "xs", children: "GREENHOUSES" }),
    greenhouses.map((g, i) => /* @__PURE__ */ jsx(
      GreenhouseEntryRow,
      {
        g,
        titlePrefix: g.cropResource,
        ambientRadiationRadPerSecond,
        held
      },
      `${g.cropResource}-${i}`
    ))
  ] });
}
registerAugment({
  id: "life-support-greenhouse",
  augments: "ship-systems.life-support",
  component: GreenhouseSection,
  owner: KERBALISM
});

// src/ShipSystems/diagnostics.tsx
import { useCommand, useTelemetry } from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge2,
  Button,
  Cluster as Cluster2,
  DataTable,
  EmptyState,
  ModalProvider,
  NULL_DISPLAY as NULL_DISPLAY2,
  Stack as Stack2,
  Tag,
  Text as Text2,
  useModal
} from "@ksp-gonogo/ui-kit";
import { useEffect, useSyncExternalStore } from "react";
import { Fragment, jsx as jsx2, jsxs as jsxs2 } from "react/jsx-runtime";
var useDeviceSet = () => useCommand("kerbalism.device.set");
var useScriptSet = () => useCommand("kerbalism.script.set");
var NOTHING = {
  devices: void 0,
  scripts: void 0,
  log: void 0,
  parts: void 0,
  held: false,
  deviceSet: void 0,
  scriptSet: void 0
};
var current = NOTHING;
var listeners = /* @__PURE__ */ new Set();
function publish(next) {
  if (next.devices === current.devices && next.scripts === current.scripts && next.log === current.log && next.parts === current.parts && next.held === current.held && next.deviceSet === current.deviceSet && next.scriptSet === current.scriptSet) {
    return;
  }
  current = next;
  for (const listener of listeners) listener();
}
function subscribe(listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function useDiagnostics() {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => NOTHING
  );
}
function scriptLabel(type) {
  if (!type) return NULL_DISPLAY2;
  const words = type.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
function levelLabel(level) {
  return level ? level.toUpperCase() : NULL_DISPLAY2;
}
function conditionLabel(condition) {
  switch (condition) {
    case "nominal":
      return "good";
    case "service-due":
      return "service due";
    case "failed":
    case "failed-critical":
      return "broken";
    default:
      return "unknown";
  }
}
function conditionTone(condition) {
  switch (condition) {
    case "nominal":
      return "neutral";
    case "service-due":
      return "warn";
    case "failed":
    case "failed-critical":
      return "nogo";
    default:
      return "info";
  }
}
function levelTone(level) {
  switch (level) {
    case "fatality":
    case "danger":
      return "nogo";
    case "warning":
    case "breakdown":
      return "warn";
    case "relax":
      return "go";
    default:
      return "neutral";
  }
}
function DeviceSwitch({ device }) {
  const { deviceSet } = useDiagnostics();
  if (!deviceSet || !device.id) return null;
  const name = device.name ?? "device";
  return /* @__PURE__ */ jsxs2(Cluster2, { justify: "end", wrap: false, children: [
    /* @__PURE__ */ jsx2(
      Button,
      {
        command: deviceSet.with(
          { deviceId: device.id, on: true },
          { label: `Switch ${name} on` }
        ),
        variant: "ghost",
        size: "sm",
        tone: "go",
        "aria-label": `Switch ${name} on`,
        children: "On"
      }
    ),
    /* @__PURE__ */ jsx2(
      Button,
      {
        command: deviceSet.with(
          { deviceId: device.id, on: false },
          { label: `Switch ${name} off` }
        ),
        variant: "ghost",
        size: "sm",
        "aria-label": `Switch ${name} off`,
        children: "Off"
      }
    )
  ] });
}
var deviceColumns = [
  {
    key: "device",
    header: "Device",
    rowHeader: true,
    width: "100%",
    minWidth: "14ch",
    render: (d) => /* @__PURE__ */ jsxs2(Fragment, { children: [
      d.name ?? NULL_DISPLAY2,
      d.partName ? /* @__PURE__ */ jsxs2(Fragment, { children: [
        " ",
        /* @__PURE__ */ jsx2(Tag, { label: d.partName, name: true })
      ] }) : null
    ] })
  },
  {
    key: "state",
    header: "State",
    align: "end",
    render: (d) => d.status ? /* @__PURE__ */ jsx2(Badge2, { size: "sm", children: d.status }) : NULL_DISPLAY2
  },
  {
    key: "switch",
    header: "Switch",
    align: "end",
    render: (d) => /* @__PURE__ */ jsx2(DeviceSwitch, { device: d })
  }
];
var scriptColumns = [
  {
    key: "script",
    header: "Script",
    rowHeader: true,
    width: "100%",
    render: (s) => scriptLabel(s.type)
  },
  {
    key: "devices",
    header: "Devices",
    align: "end",
    value: (s) => s.deviceCount
  }
];
function stateWords(state) {
  if (state == null) return "not set";
  return state ? "on" : "off";
}
function ScriptDeviceControls({
  script,
  device
}) {
  const { scriptSet } = useDiagnostics();
  if (!scriptSet || !device.id) return null;
  const name = device.name ?? "device";
  const label = scriptLabel(script);
  const setTo = (state, words) => /* @__PURE__ */ jsx2(
    Button,
    {
      command: scriptSet.with(
        {
          scriptType: script,
          deviceId: device.id,
          state: state ?? void 0
        },
        { label: `${label} script: ${words} ${name}` }
      ),
      variant: "ghost",
      size: "sm",
      "aria-label": `${label} script: ${words} ${name}`,
      children: words === "remove" ? "Remove" : words === "on" ? "On" : "Off"
    }
  );
  return /* @__PURE__ */ jsxs2(Cluster2, { justify: "end", wrap: false, children: [
    setTo(true, "on"),
    setTo(false, "off"),
    setTo(null, "remove")
  ] });
}
function ScriptEditor({
  scripts,
  devices
}) {
  return /* @__PURE__ */ jsx2(Fragment, { children: scripts.map((script) => {
    const type = script.type ?? "";
    const states = new Map(
      (script.states ?? []).map((st) => [st.deviceId, st.on])
    );
    return /* @__PURE__ */ jsxs2(Stack2, { children: [
      /* @__PURE__ */ jsx2(Text2, { weight: "semibold", children: `${scriptLabel(type)} script` }),
      /* @__PURE__ */ jsx2(
        DataTable,
        {
          caption: `What the ${scriptLabel(type).toLowerCase()} script does to each device`,
          columns: [
            {
              key: "device",
              header: "Device",
              rowHeader: true,
              width: "100%",
              render: (d) => d.name ?? NULL_DISPLAY2
            },
            {
              key: "state",
              header: "Sets",
              align: "end",
              render: (d) => /* @__PURE__ */ jsx2(Badge2, { size: "sm", children: stateWords(states.get(d.id)) })
            },
            {
              key: "set",
              header: "Change",
              align: "end",
              render: (d) => /* @__PURE__ */ jsx2(ScriptDeviceControls, { script: type, device: d })
            }
          ],
          rows: devices,
          rowKey: (d) => d.id ?? d.name ?? ""
        }
      )
    ] }, type);
  }) });
}
function HeldNote() {
  const { held } = useDiagnostics();
  return held ? /* @__PURE__ */ jsx2(Badge2, { tone: "info", size: "sm", children: "held" }) : null;
}
function AutoWindow() {
  const { devices, scripts } = useDiagnostics();
  if (devices === void 0 && scripts === void 0) {
    return /* @__PURE__ */ jsx2(EmptyState, { children: NULL_DISPLAY2 });
  }
  return /* @__PURE__ */ jsxs2(Stack2, { children: [
    /* @__PURE__ */ jsx2(HeldNote, {}),
    /* @__PURE__ */ jsx2(
      DataTable,
      {
        caption: "Devices Kerbalism can switch",
        columns: deviceColumns,
        rows: devices ?? [],
        rowKey: (d) => d.id ?? d.name ?? "",
        empty: /* @__PURE__ */ jsx2(EmptyState, { children: "No devices" })
      }
    ),
    /* @__PURE__ */ jsx2(
      DataTable,
      {
        caption: "Event scripts and the devices each sets",
        columns: scriptColumns,
        rows: scripts ?? [],
        rowKey: (s) => s.type ?? "",
        empty: /* @__PURE__ */ jsx2(EmptyState, { children: "No scripts" })
      }
    ),
    scripts && devices ? /* @__PURE__ */ jsx2(ScriptEditor, { scripts, devices }) : null
  ] });
}
var logColumns = [
  {
    key: "level",
    header: "Level",
    render: (e) => /* @__PURE__ */ jsx2(Badge2, { size: "sm", tone: levelTone(e.level), children: levelLabel(e.level) })
  },
  {
    key: "message",
    header: "Message",
    width: "100%",
    minWidth: "18ch",
    render: (e) => e.message ?? NULL_DISPLAY2
  }
];
function LogWindow() {
  const { log } = useDiagnostics();
  if (log === void 0) return /* @__PURE__ */ jsx2(EmptyState, { children: NULL_DISPLAY2 });
  return /* @__PURE__ */ jsxs2(Stack2, { children: [
    /* @__PURE__ */ jsx2(HeldNote, {}),
    /* @__PURE__ */ jsx2(
      DataTable,
      {
        caption: "Kerbalism's message log, newest first",
        columns: logColumns,
        rows: log.map((entry, index) => ({ ...entry, index })),
        rowKey: (e) => String(e.index),
        empty: /* @__PURE__ */ jsx2(EmptyState, { children: "No messages" })
      }
    )
  ] });
}
var failureColumns = [
  {
    key: "part",
    header: "Part",
    rowHeader: true,
    width: "100%",
    minWidth: "14ch",
    render: (p) => p.title ?? NULL_DISPLAY2
  },
  {
    key: "condition",
    header: "Condition",
    align: "end",
    render: (p) => /* @__PURE__ */ jsx2(Badge2, { size: "sm", tone: conditionTone(p.condition), children: conditionLabel(p.condition) })
  }
];
function groupParts(parts) {
  const groups = /* @__PURE__ */ new Map();
  for (const part of parts) {
    const key = part.redundancyGroup ?? "";
    groups.set(key, [...groups.get(key) ?? [], part]);
  }
  return [...groups].map(([key, rows]) => ({
    id: key || "ungrouped",
    title: key || NULL_DISPLAY2,
    rows
  }));
}
function FailuresWindow() {
  const { parts } = useDiagnostics();
  if (parts === void 0) return /* @__PURE__ */ jsx2(EmptyState, { children: NULL_DISPLAY2 });
  return /* @__PURE__ */ jsxs2(Stack2, { children: [
    /* @__PURE__ */ jsx2(HeldNote, {}),
    /* @__PURE__ */ jsx2(
      DataTable,
      {
        caption: "Parts that can fail, grouped by Kerbalism's group name",
        columns: failureColumns,
        sections: groupParts(parts),
        rowKey: (p) => p.partId ?? p.title ?? "",
        empty: /* @__PURE__ */ jsx2(EmptyState, { children: "No parts" })
      }
    )
  ] });
}
function DiagnosticsButtonRow() {
  const { open } = useModal();
  const { log, parts } = useDiagnostics();
  const brokenOrDue = parts?.filter((p) => p.condition !== "nominal").length ?? null;
  return /* @__PURE__ */ jsxs2(Cluster2, { justify: "start", wrap: true, children: [
    /* @__PURE__ */ jsx2(Button, { size: "sm", onClick: () => open(/* @__PURE__ */ jsx2(AutoWindow, {}), { title: "Auto" }), children: "Auto" }),
    /* @__PURE__ */ jsx2(Button, { size: "sm", onClick: () => open(/* @__PURE__ */ jsx2(LogWindow, {}), { title: "Log" }), children: log !== void 0 && log.length > 0 ? `Log ${log.length}` : "Log" }),
    /* @__PURE__ */ jsx2(
      Button,
      {
        size: "sm",
        onClick: () => open(/* @__PURE__ */ jsx2(FailuresWindow, {}), { title: "Failures" }),
        children: brokenOrDue !== null && brokenOrDue > 0 ? `Failures ${brokenOrDue}` : "Failures"
      }
    )
  ] });
}
function DiagnosticsButtons() {
  const diagnostics = useTelemetry("kerbalism.diagnostics");
  const partsReading = useTelemetry("kerbalism.reliabilityParts");
  const deviceSet = useDeviceSet();
  const scriptSet = useScriptSet();
  const body = diagnostics.state === "observed" || diagnostics.state === "held" ? diagnostics.value : void 0;
  const parts = partsReading.state === "observed" || partsReading.state === "held" ? partsReading.value : void 0;
  const held = diagnostics.state === "held" || partsReading.state === "held";
  const devices = body?.devices ?? void 0;
  const scripts = body?.scripts ?? void 0;
  const log = body?.log ?? void 0;
  useEffect(() => {
    publish({ devices, scripts, log, parts, held, deviceSet, scriptSet });
  }, [devices, scripts, log, parts, held, deviceSet, scriptSet]);
  useEffect(() => () => publish(NOTHING), []);
  return /* @__PURE__ */ jsx2(ModalProvider, { children: /* @__PURE__ */ jsx2(DiagnosticsButtonRow, {}) });
}

// src/ShipSystems/RadiationSection.tsx
import { value as value3 } from "@ksp-gonogo/sitrep-sdk";
import {
  Cluster as Cluster4,
  Graph,
  magnitudeOf as magnitudeOf4,
  Stack as Stack3,
  Text as Text3,
  Unit as Unit2
} from "@ksp-gonogo/ui-kit";
import { useEffect as useEffect2, useState } from "react";

// src/CrewSurvival/summary.tsx
import { registerAugment as registerAugment2, useTelemetry as useTelemetry2 } from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge3,
  Cluster as Cluster3,
  magnitudeOf as magnitudeOf3,
  ReadoutCaption,
  Unit
} from "@ksp-gonogo/ui-kit";
import { jsx as jsx3, jsxs as jsxs3 } from "react/jsx-runtime";
var HIGH_RADIATION_RAD_PER_HOUR = 0.5;
function radiationSummaryFor(weather) {
  if (!weather) return null;
  if (weather.stormInProgress === true) {
    return { label: "Radiation storm in progress", severity: "nogo" };
  }
  const doseRadPerSecond = magnitudeOf3(
    weather.habitatRadiationRadPerSecond ?? weather.radiationRadPerSecond
  );
  if (doseRadPerSecond === null) return null;
  const doseRadPerHour = doseRadPerSecond * 3600;
  if (doseRadPerHour >= HIGH_RADIATION_RAD_PER_HOUR) {
    return { label: "High radiation environment", severity: "warn" };
  }
  return null;
}
function CrewRadiationSummaryAugment(_props) {
  const weatherReading = useTelemetry2("kerbalism.spaceweather");
  const weather = weatherReading.state === "observed" ? weatherReading.value : void 0;
  const summary = radiationSummaryFor(weather);
  if (!summary) return null;
  const doseValue = weather?.habitatRadiationRadPerSecond ?? weather?.radiationRadPerSecond;
  return /* @__PURE__ */ jsxs3(
    Cluster3,
    {
      wrap: true,
      align: "center",
      role: "status",
      "aria-live": "polite",
      "aria-label": "crew radiation status",
      children: [
        /* @__PURE__ */ jsx3(Badge3, { tone: summary.severity, size: "sm", children: summary.label }),
        doseValue && /* @__PURE__ */ jsx3(ReadoutCaption, { children: /* @__PURE__ */ jsx3(Unit, { value: doseValue }) })
      ]
    }
  );
}
registerAugment2({
  id: "crew-status-radiation-summary",
  augments: "crew-status.summary",
  component: CrewRadiationSummaryAugment,
  requires: "kerbalism",
  owner: KERBALISM
});

// src/ShipSystems/RadiationSection.tsx
import { jsx as jsx4, jsxs as jsxs4 } from "react/jsx-runtime";
var RADIATION_WINDOW_SEC = 600;
var MIN_SAMPLE_GAP_UT = 2;
function pushRadiationSample(buffer, sample, windowSec = RADIATION_WINDOW_SEC, minGapUt = MIN_SAMPLE_GAP_UT) {
  if (sample.ambientRadPerSec === null && sample.shieldedRadPerSec === null) {
    return buffer;
  }
  const last = buffer[buffer.length - 1];
  if (last) {
    if (sample.ut < last.ut - minGapUt) return [sample];
    if (sample.ut - last.ut < minGapUt) return buffer;
  }
  const next = [...buffer, sample];
  const cutoff = sample.ut - windowSec;
  const start = next.findIndex((s) => s.ut >= cutoff);
  return start <= 0 ? next : next.slice(start);
}
function useRadiationHistory(weather, utNow) {
  const [history, setHistory] = useState([]);
  const ambientRadPerSec = magnitudeOf4(weather?.radiationRadPerSecond);
  const shieldedRadPerSec = magnitudeOf4(
    weather?.habitatRadiationRadPerSecond ?? weather?.radiationRadPerSecond
  );
  const hasWeather = weather !== void 0;
  useEffect2(() => {
    if (!hasWeather || utNow === void 0) return;
    setHistory(
      (prev) => pushRadiationSample(prev, {
        ut: utNow,
        ambientRadPerSec,
        shieldedRadPerSec
      })
    );
  }, [hasWeather, utNow, ambientRadPerSec, shieldedRadPerSec]);
  return history;
}
var RAD_PER_SEC_TO_RAD_PER_HOUR = 3600;
function toRadPerHourSeries(history, pick) {
  const points = [];
  const breaks = [];
  let dropped = false;
  for (const s of history) {
    const radPerSec = pick(s);
    if (radPerSec === null) {
      dropped = true;
      continue;
    }
    if (dropped && points.length > 0) breaks.push(points.length);
    dropped = false;
    points.push({ x: s.ut, y: radPerSec * RAD_PER_SEC_TO_RAD_PER_HOUR });
  }
  return { points, breaks };
}
function chartData(trace) {
  return {
    x: trace.points.map((p) => p.x),
    y: trace.points.map((p) => p.y / RAD_PER_SEC_TO_RAD_PER_HOUR),
    breaks: trace.breaks
  };
}
function niceCeil(v) {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const base = 10 ** Math.floor(Math.log10(v));
  const mantissa = v / base;
  for (const step2 of [1, 2, 2.5, 5]) {
    if (mantissa <= step2) return step2 * base;
  }
  return 10 * base;
}
function doseRateDecimals(radPerHour) {
  const abs = Math.abs(radPerHour);
  if (abs >= 100) return 0;
  if (abs >= 10) return 1;
  if (abs >= 1) return 2;
  return 3;
}
function locationLabel(weather) {
  const labels = [];
  if (weather.innerBelt === true) labels.push("Inner belt");
  if (weather.outerBelt === true) labels.push("Outer belt");
  if (labels.length === 0) {
    labels.push(weather.magnetosphere === true ? "Magnetosphere" : "None");
  }
  return labels.join(" \xB7 ");
}
function RadiationSection({ weather, utNow }) {
  const history = useRadiationHistory(weather, utNow);
  if (!weather) return null;
  const hasTrend = history.length >= 2;
  const location = locationLabel(weather);
  const ambientRadPerSec = magnitudeOf4(weather.radiationRadPerSecond);
  const shieldedRadPerSec = magnitudeOf4(
    weather.habitatRadiationRadPerSecond ?? weather.radiationRadPerSecond
  );
  const ambientValue = ambientRadPerSec === null ? null : value3("rad/s", ambientRadPerSec);
  const shieldedValue = shieldedRadPerSec === null ? null : value3("rad/s", shieldedRadPerSec);
  const ambientRadPerHour = ambientRadPerSec === null ? null : ambientRadPerSec * RAD_PER_SEC_TO_RAD_PER_HOUR;
  const shieldedRadPerHour = shieldedRadPerSec === null ? null : shieldedRadPerSec * RAD_PER_SEC_TO_RAD_PER_HOUR;
  const ambientHigh = ambientRadPerHour !== null && ambientRadPerHour > HIGH_RADIATION_RAD_PER_HOUR;
  const shieldedHigh = shieldedRadPerHour !== null && shieldedRadPerHour > HIGH_RADIATION_RAD_PER_HOUR;
  const ambient = toRadPerHourSeries(history, (s) => s.ambientRadPerSec);
  const shielded = toRadPerHourSeries(history, (s) => s.shieldedRadPerSec);
  const ambientPoints = ambient.points;
  const shieldedPoints = shielded.points;
  const series = [
    {
      id: "ambient",
      label: "Ambient",
      axis: "primary",
      color: ambientHigh ? "var(--color-warn-mark)" : "var(--color-text-muted)",
      data: chartData(ambient)
    },
    {
      id: "shielded",
      label: "Shielded",
      axis: "primary",
      color: shieldedHigh ? "var(--color-nogo-mark)" : "var(--color-info-mark)",
      data: chartData(shielded)
    }
  ];
  const allPoints = [...ambientPoints, ...shieldedPoints];
  const xDomain = allPoints.length === 0 ? [0, 1] : [
    Math.min(...allPoints.map((p) => p.x)),
    Math.max(...allPoints.map((p) => p.x))
  ];
  const dataMaxRadPerHour = Math.max(
    ambientRadPerHour ?? 0,
    shieldedRadPerHour ?? 0,
    ...ambientPoints.map((p) => p.y),
    ...shieldedPoints.map((p) => p.y)
  );
  const yMax = niceCeil(
    Math.max(dataMaxRadPerHour, HIGH_RADIATION_RAD_PER_HOUR * 2)
  );
  return (
    // No Card, no side-by-side badge column: the graph is OPEN and spans
    // the widget's full width (see the header doc comment). Belt/location
    // moved below as plain low-emphasis text; `role="status"` stays on that
    // text (not a Stack of badges) since it is still the one bit of this
    // section that changes without the operator watching for it.
    /* @__PURE__ */ jsxs4(Stack3, { children: [
      /* @__PURE__ */ jsx4(
        Graph,
        {
          chrome: "bare",
          density: "compact",
          hideXAxis: true,
          series,
          xDomain,
          yDomainPrimary: [0, yMax / RAD_PER_SEC_TO_RAD_PER_HOUR],
          yUnit: "rad/s",
          thresholds: [
            {
              id: "safe",
              label: "Safe threshold",
              kind: "marker",
              value: value3(
                "rad/s",
                HIGH_RADIATION_RAD_PER_HOUR / RAD_PER_SEC_TO_RAD_PER_HOUR
              )
            }
          ],
          notice: hasTrend ? void 0 : "Collecting radiation history...",
          height: 96,
          "aria-label": "Radiation dose rate trend: ambient versus shielded, last 10 minutes"
        }
      ),
      /* @__PURE__ */ jsxs4(Cluster4, { justify: "between", style: { marginTop: "var(--gap-caption)" }, children: [
        /* @__PURE__ */ jsxs4(Text3, { tone: ambientHigh ? "warn" : void 0, size: "xs", children: [
          "Ambient",
          " ",
          /* @__PURE__ */ jsx4(
            Unit2,
            {
              value: ambientValue,
              decimals: doseRateDecimals(ambientRadPerHour ?? 0)
            }
          )
        ] }),
        /* @__PURE__ */ jsxs4(Text3, { tone: shieldedHigh ? "nogo" : "info", size: "xs", children: [
          "Shielded",
          " ",
          /* @__PURE__ */ jsx4(
            Unit2,
            {
              value: shieldedValue,
              decimals: doseRateDecimals(shieldedRadPerHour ?? 0)
            }
          )
        ] })
      ] }),
      /* @__PURE__ */ jsx4(Text3, { level: "muted", size: "xs", role: "status", "aria-live": "polite", children: location })
    ] })
  );
}

// src/ShipSystems/SuitSection.tsx
import { value as value4 } from "@ksp-gonogo/sitrep-sdk";
import {
  Meter,
  MeterStack,
  magnitudeOf as magnitudeOf5,
  Stack as Stack4,
  Text as Text4,
  writeQuantity
} from "@ksp-gonogo/ui-kit";
import { jsx as jsx5, jsxs as jsxs5 } from "react/jsx-runtime";
function levelTone2(fraction) {
  if (fraction === null) return void 0;
  if (fraction < 0.1) return "nogo";
  if (fraction < 0.25) return "warn";
  return "go";
}
function accumulatorTone(fraction) {
  if (fraction >= 0.8) return "nogo";
  if (fraction >= 0.5) return "warn";
  return "go";
}
function amountLabel(amount, capacity) {
  if (amount === null || capacity === null) return void 0;
  return `${Math.round(amount * 10) / 10} / ${Math.round(capacity * 10) / 10}`;
}
function SuitSection({
  eva,
  displayName
}) {
  const resources = Object.entries(eva.resources ?? {});
  const radPerSec = magnitudeOf5(eva.radiationRadPerSecond);
  const rules = (eva.rules ?? []).flatMap((rule) => {
    const problem = magnitudeOf5(rule.problem);
    const threshold = magnitudeOf5(rule.fatalThreshold);
    if (problem === null || threshold === null || threshold <= 0) return [];
    return [{ name: rule.name ?? "", fraction: Math.min(1, Math.max(0, problem / threshold)) }];
  });
  return /* @__PURE__ */ jsxs5(Stack4, { gap: "caption", "data-testid": "suit-section", children: [
    eva.name && /* @__PURE__ */ jsx5(Text4, { size: "xs", children: eva.name }),
    /* @__PURE__ */ jsxs5(MeterStack, { children: [
      resources.map(([name, resource]) => {
        const amount = magnitudeOf5(resource.amount);
        const capacity = magnitudeOf5(resource.capacity);
        const fraction = amount === null || capacity === null || capacity <= 0 ? null : Math.min(1, Math.max(0, amount / capacity));
        return /* @__PURE__ */ jsx5(
          Meter,
          {
            label: displayName(name),
            value: fraction === null ? null : value4("ratio", fraction),
            tone: levelTone2(fraction),
            valueLabel: amountLabel(amount, capacity)
          },
          name
        );
      }),
      rules.map((rule) => /* @__PURE__ */ jsx5(
        Meter,
        {
          label: rule.name.charAt(0).toUpperCase() + rule.name.slice(1),
          value: value4("ratio", rule.fraction),
          tone: accumulatorTone(rule.fraction),
          valueLabel: writeQuantity(value4("%", rule.fraction * 100), { decimals: 0 })
        },
        rule.name
      ))
    ] }),
    radPerSec !== null && /* @__PURE__ */ jsxs5(Text4, { size: "xs", children: [
      "Exposure ",
      (radPerSec * 3600).toFixed(doseRateDecimals(radPerSec * 3600)),
      " rad/h"
    ] })
  ] });
}

// src/ShipSystems/resourceColorMap.ts
import { resourceColor } from "@ksp-gonogo/ui-kit";
import { useMemo } from "react";
var KEY_SEPARATOR = "\0";
function useResourceColorMap(names) {
  const memberKey = useMemo(
    () => [...new Set(names)].sort().join(KEY_SEPARATOR),
    [names]
  );
  return useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    if (memberKey.length === 0) return map;
    for (const name of memberKey.split(KEY_SEPARATOR)) {
      map.set(name, resourceColor(name));
    }
    return map;
  }, [memberKey]);
}

// src/ShipSystems/index.tsx
import { Fragment as Fragment2, jsx as jsx6, jsxs as jsxs6 } from "react/jsx-runtime";
var SOON_EMPTY_SEC = 600;
function fill(fraction) {
  return fraction === null ? null : value5("ratio", fraction);
}
function formatTimeToEmpty(sec) {
  if (sec == null || !Number.isFinite(sec)) return "steady";
  return speakQuantity(value5("s", Math.max(0, sec)));
}
function formatRate(perSecond) {
  if (!Number.isFinite(perSecond) || perSecond === 0) return "0/s";
  const sign = perSecond > 0 ? "+" : "";
  return `${sign}${fmtAmt(perSecond)}/s`;
}
function toneForRow(row, utNow) {
  if (row.role === "root") return "nogo";
  const emptyIn = secondsToFloor(row, utNow);
  if (emptyIn !== null && emptyIn < SOON_EMPTY_SEC) return "nogo";
  if (row.belowLowThreshold === true) return "warn";
  if (row.role === "downstream") return "warn";
  if (emptyIn !== null && row.fraction !== null && row.fraction < 0.2) {
    return "warn";
  }
  return "neutral";
}
function modelledRow(row, modelled) {
  const figure = modelled?.[row.name];
  if (figure === void 0 || row.capacity <= 0) return {};
  return { amount: figure.amount };
}
function secondsToCrossing(row, utNow) {
  if (row.crossing === null || utNow === void 0) return null;
  const seconds2 = row.crossing.atUt - utNow;
  return Number.isFinite(seconds2) ? seconds2 : null;
}
function secondsToFloor(row, utNow) {
  return row.crossing?.boundary === "floor" ? secondsToCrossing(row, utNow) : null;
}
function crossingWord(row) {
  return row.crossing?.boundary === "ceiling" ? "full" : "empty";
}
function isStable(row) {
  return row.crossing === null && row.ratePerSecond === 0;
}
function crossingSpoken(row, utNow) {
  const seconds2 = secondsToCrossing(row, utNow);
  if (seconds2 === null) return isStable(row) ? "stable" : null;
  const word = crossingWord(row);
  return seconds2 > 0 ? `${word} in ${speakQuantity(value5("s", seconds2))}, modelled` : `modelled ${word} by now`;
}
function rowValueLabel(row, utNow, modelled = {}) {
  if (row.capacity <= 0) return "not fitted";
  const crossing = crossingSpoken(row, utNow);
  const reckoned = modelled.amount !== void 0 && standsApart(row.amount, modelled.amount, writtenAs(fmtAmt)) ? `, modelled to SCET ${fmtAmt(modelled.amount)}` : "";
  return `${fmtAmt(row.amount)} / ${fmtAmt(row.capacity)}${reckoned}${crossing === null ? "" : ` \xB7 ${crossing}`}`;
}
function RowValueDisplay({
  row,
  modelled = {}
}) {
  if (row.capacity <= 0) return /* @__PURE__ */ jsx6(Fragment2, { children: "not fitted" });
  return /* @__PURE__ */ jsxs6(Fragment2, { children: [
    fmtAmt(row.amount),
    /* @__PURE__ */ jsx6(
      ModelledAlongside,
      {
        observed: row.amount,
        modelled: modelled.amount,
        write: fmtAmt
      }
    ),
    " / ",
    fmtAmt(row.capacity),
    /* @__PURE__ */ jsx6(CrossingTime, { row, lead: " \xB7 " })
  ] });
}
function CrossingTime({
  row,
  lead = "",
  approx = false
}) {
  const ledger = useContext(LedgerReadingContext);
  const utNow = useContext(ViewUtContext);
  const seconds2 = secondsToCrossing(row, utNow);
  if (seconds2 === null) return isStable(row) ? /* @__PURE__ */ jsxs6(Fragment2, { children: [
    lead,
    "stable"
  ] }) : null;
  const word = crossingWord(row);
  if (seconds2 <= 0) {
    return /* @__PURE__ */ jsxs6(Fragment2, { children: [
      lead,
      "modelled ",
      word,
      " by now"
    ] });
  }
  const left2 = value5("s", seconds2);
  return /* @__PURE__ */ jsxs6(Fragment2, { children: [
    lead,
    word,
    " in ",
    approx ? "~" : "",
    /* @__PURE__ */ jsx6(Unit3, { value: ledger ? combineReadings([ledger], () => left2) : left2 }),
    ", modelled"
  ] });
}
var LedgerReadingContext = createContext(
  void 0
);
var ViewUtContext = createContext(void 0);
function wearTone(w, utNow) {
  const seconds2 = secondsToCrossing(w, utNow);
  if (seconds2 !== null && seconds2 < SOON_EMPTY_SEC) {
    return "nogo";
  }
  if (w.fraction !== null && w.fraction < 0.2) return "warn";
  return "neutral";
}
function wearValueLabel(w, utNow) {
  if (w.capacity <= 0) return "not fitted";
  const level = `${fmtAmt(w.amount)} / ${fmtAmt(w.capacity)}`;
  if (w.drainPerSecond === null) return level;
  if (w.drainPerSecond === 0) return `${level} \xB7 stable`;
  return `${level} \xB7 ${formatTimeToEmpty(secondsToCrossing(w, utNow))}`;
}
function toProcessRow(p, index) {
  return {
    id: p.resource || p.title || `process-${index}`,
    name: p.title || p.resource || "Process",
    state: p.broken === true ? "broken" : p.running === true ? "running" : p.broken == null || p.running == null ? "unknown" : "idle"
  };
}
function processSeverity(state) {
  if (state === "broken") return "nogo";
  return state === "unknown" ? "warn" : void 0;
}
function toGreenhouseRow(g) {
  return {
    cropResource: g.cropResource || "Food",
    natural: magnitudeOf6(g.natural),
    artificial: magnitudeOf6(g.artificial),
    // Unreachable today rather than justified: no producer fills `greenhouses`
    // at all (the contract says so on the field), so this coerces nothing. It
    // needs revisiting the day the capture starts emitting them.
    active: g.active ?? false,
    issue: g.issue ?? "",
    radiationToleranceRadPerSec: magnitudeOr3(g.radiationToleranceRadPerSec, 0),
    foodRatePerSec: magnitudeOf6(g.foodRatePerSec)
  };
}
function ShipSystemsComponent(_props) {
  const shipReading = useProcessor(SHIP_SYSTEMS);
  const ship = shipReading?.state === "observed" || shipReading?.state === "held" ? shipReading.value : void 0;
  const weatherReading = useTelemetry3("kerbalism.spaceweather");
  const weather = weatherReading.state === "observed" ? weatherReading.value : void 0;
  const evaReading = useTelemetry3("kerbalism.eva");
  const eva = evaReading.state === "observed" ? evaReading.value : void 0;
  const identityReading = useTelemetry3("vessel.identity");
  const craftIsKerbal = (identityReading.state === "observed" || identityReading.state === "held") && identityReading.value.vesselType === VesselType.EVA;
  const utNow = useUtNow();
  if (craftIsKerbal) {
    return /* @__PURE__ */ jsx6(
      Panel,
      {
        panelTitle: "Ship Systems",
        sections: /* @__PURE__ */ jsx6(Section2, { full: true, children: eva ? /* @__PURE__ */ jsxs6(Fragment2, { children: [
          /* @__PURE__ */ jsx6(SectionHead, { label: "Suit" }),
          /* @__PURE__ */ jsx6(
            SuitSection,
            {
              eva,
              displayName: (name) => ship?.profile?.resources?.[name]?.displayName ?? name
            }
          )
        ] }) : /* @__PURE__ */ jsx6(EmptyState2, { layout: "fill", role: "status", "aria-live": "polite", children: "Waiting for the suit..." }) })
      }
    );
  }
  if (!ship) {
    return /* @__PURE__ */ jsx6(
      Panel,
      {
        panelTitle: "Ship Systems",
        sections: /* @__PURE__ */ jsx6(Section2, { full: true, children: /* @__PURE__ */ jsx6(EmptyState2, { layout: "fill", role: "status", "aria-live": "polite", children: "Waiting for Kerbalism telemetry..." }) })
      }
    );
  }
  const { summary } = ship;
  const hasAnyResource = summary.supplies.length > 0 || summary.other.length > 0 || summary.wear.length > 0;
  if (!hasAnyResource) {
    return /* @__PURE__ */ jsx6(
      Panel,
      {
        panelTitle: "Ship Systems",
        sections: /* @__PURE__ */ jsx6(Section2, { full: true, children: /* @__PURE__ */ jsx6(EmptyState2, { layout: "fill", role: "status", "aria-live": "polite", children: "No Kerbalism profile reported for this vessel yet." }) })
      }
    );
  }
  return /* @__PURE__ */ jsx6(LedgerReadingContext.Provider, { value: shipReading, children: /* @__PURE__ */ jsx6(ViewUtContext.Provider, { value: utNow, children: /* @__PURE__ */ jsx6(
    ShipSystemsBody,
    {
      ship,
      weather,
      eva,
      utNow,
      held: shipReading?.state === "held",
      modelled: modelledBeyondReceived(ship.figures)
    }
  ) }) });
}
function overallStatus(ship, utNow, anyGreenhouseHalted) {
  if (ship.summary.causes.length > 0)
    return { label: "Critical", tone: "nogo" };
  const tones = ship.summary.supplies.map((row) => toneForRow(row, utNow));
  if (tones.includes("nogo")) return { label: "Critical", tone: "nogo" };
  if (tones.includes("warn") || anyGreenhouseHalted)
    return { label: "Degraded", tone: "warn" };
  return { label: "Nominal", tone: "go" };
}
function ShipSystemsBody({
  ship,
  weather,
  eva,
  utNow,
  held,
  modelled
}) {
  const { summary } = ship;
  const rowsByDisplayName = new Map(
    [...summary.supplies, ...summary.other].map((r) => [r.displayName, r])
  );
  const habitat = ship.lifeSupport?.habitat;
  const processes = (ship.lifeSupport?.processes ?? []).map(toProcessRow);
  const greenhouses = (ship.lifeSupport?.greenhouses ?? []).map(
    toGreenhouseRow
  );
  const ambientRadiationRadPerSecond = magnitudeOr3(
    weather?.radiationRadPerSecond,
    0
  );
  const ecRow = summary.supplies.find((r) => r.name === "ElectricCharge") ?? summary.other.find((r) => r.name === "ElectricCharge");
  const inSunlight = weather?.inSunlight ?? null;
  const panelExposure = magnitudeOf6(weather?.solarPanelExposure);
  const runningCount = processes.filter((p) => p.state === "running").length;
  const brokenCount = processes.filter((p) => p.state === "broken").length;
  const unknownCount = processes.filter((p) => p.state === "unknown").length;
  const processSummary = brokenCount > 0 ? `${runningCount} running \xB7 ${brokenCount} broken` : unknownCount > 0 ? `${runningCount} running \xB7 ${unknownCount} unread` : `${runningCount} / ${processes.length} running`;
  const pressureRatio = magnitudeOf6(habitat?.pressure);
  const pressurized = pressureRatio === null ? null : pressureRatio > 0.5;
  const comfort = magnitudeOf6(habitat?.comfort);
  const poisoning = magnitudeOf6(habitat?.poisoning);
  const anyGreenhouseHalted = greenhouses.some(
    (g) => radiationTooHigh(g, ambientRadiationRadPerSecond)
  );
  const status = overallStatus(ship, utNow, anyGreenhouseHalted);
  const levelsRead = ship.levels.state === "observed" || ship.levels.state === "held";
  const resourceColors = useResourceColorMap([
    ...summary.supplies.map((r) => r.name),
    ...summary.other.map((r) => r.name)
  ]);
  return /* @__PURE__ */ jsx6(
    Panel,
    {
      panelTitle: "Ship Systems",
      panelAside: (
        // No status without a level to judge: a "Nominal" over absent levels is a reading nobody took.
        levelsRead && /* @__PURE__ */ jsx6(Badge4, { role: "status", "aria-live": "polite", tone: status.tone, children: held ? `${status.label} \xB7 held` : status.label })
      ),
      panelFooter: (
        // The power footer, PINNED below the scroller by the Panel itself
        // (not merely rendered last, which still scrolled away with the
        // body): ElectricCharge is universal across every Kerbalism profile,
        // so it earns the one permanently visible readout, the same
        // "duplicate the balance next to where it matters" convention the
        // funds rule uses. Rendered only when the profile carries EC.
        (ecRow || inSunlight !== null || panelExposure !== null) && /* @__PURE__ */ jsxs6(Stack5, { gap: "caption", children: [
          (inSunlight !== null || panelExposure !== null) && /* @__PURE__ */ jsxs6(Cluster5, { justify: "between", align: "center", wrap: true, children: [
            inSunlight !== null && /* @__PURE__ */ jsx6(Badge4, { tone: inSunlight ? "go" : "neutral", size: "sm", children: inSunlight ? "In sunlight" : "In shadow" }),
            panelExposure !== null && /* @__PURE__ */ jsxs6(Text5, { level: "muted", size: "xs", children: [
              "Panels ",
              /* @__PURE__ */ jsx6(Unit3, { value: weather?.solarPanelExposure, decimals: 1 })
            ] })
          ] }),
          ecRow && /* @__PURE__ */ jsx6(
            Meter2,
            {
              label: "Power",
              value: fill(ecRow.fraction),
              tone: toneForRow(ecRow, utNow),
              valueLabel: rowValueLabel(
                ecRow,
                utNow,
                modelledRow(ecRow, modelled)
              ),
              valueLabelNode: /* @__PURE__ */ jsx6(
                RowValueDisplay,
                {
                  row: ecRow,
                  modelled: modelledRow(ecRow, modelled)
                }
              )
            }
          )
        ] })
      ),
      sections: [
        eva && /* @__PURE__ */ jsxs6(Section2, { full: true, children: [
          /* @__PURE__ */ jsx6(SectionHead, { label: "Suit" }),
          /* @__PURE__ */ jsx6(
            SuitSection,
            {
              eva,
              displayName: (name) => ship.profile?.resources?.[name]?.displayName ?? name
            }
          )
        ] }, "suit"),
        /* Radiation leads the widget: the operator's own call, it is the
           attractive visual (the sparkline trend), so it earns the top
           slot rather than sitting below the resource ledger, and it spans
           because a trend reads wide. Renders nothing when no spaceweather
           frame has ever landed, matching RadiationSection's own contract. */
        weather && /* @__PURE__ */ jsxs6(Section2, { full: true, children: [
          /* @__PURE__ */ jsx6(SectionHead, { label: "Radiation" }),
          /* @__PURE__ */ jsx6(RadiationSection, { weather, utNow })
        ] }, "radiation"),
        summary.causes.length > 0 && /* Spans, like any warning the sections below it are qualified by.
        
                     A Notice rather than a Card: this is a statement ABOUT the
                     sections below it, not a record among them, and it is announced
                     when it appears. The announcement contract is the component's, so
                     this site no longer carries a hand-written role and aria-live. */
        /* @__PURE__ */ jsx6(Section2, { full: true, children: /* @__PURE__ */ jsx6(Notice, { tone: "nogo", title: "Limiting factors", children: /* @__PURE__ */ jsx6(Stack5, { gap: "caption", children: summary.causes.flatMap(
          (cause) => cause.explains.length > 0 ? cause.explains.map((explained) => {
            const explainedRow = rowsByDisplayName.get(explained);
            return /* @__PURE__ */ jsx6(
              Text5,
              {
                tone: "nogo",
                size: "xs",
                children: /* @__PURE__ */ jsx6(
                  LimitedByMessage,
                  {
                    subjectDisplayName: explained,
                    blockedBy: [cause.displayName],
                    row: explainedRow
                  }
                )
              },
              `${cause.name}-${explained}`
            );
          }) : [
            /* @__PURE__ */ jsxs6(Text5, { tone: "nogo", size: "xs", children: [
              cause.displayName,
              " is running critically low",
              secondsToFloor(cause, utNow) !== null && /* @__PURE__ */ jsxs6(Fragment2, { children: [
                " (",
                /* @__PURE__ */ jsx6(CrossingTime, { row: cause, approx: true }),
                ")"
              ] })
            ] }, cause.name)
          ]
        ) }) }) }, "causes"),
        /* @__PURE__ */ jsxs6(Section2, { children: [
          /* @__PURE__ */ jsx6(SectionHead, { label: "Supplies" }),
          /* @__PURE__ */ jsx6(MeterStack2, { children: summary.supplies.map((row) => /* @__PURE__ */ jsx6(
            ResourceLedgerRow,
            {
              row,
              ship,
              modelled: modelledRow(row, modelled),
              identityColor: resourceColors.get(row.name)
            },
            row.name
          )) })
        ] }, "supplies"),
        summary.other.length > 0 && /* @__PURE__ */ jsxs6(Section2, { children: [
          /* @__PURE__ */ jsx6(SectionHead, { label: "Other resources" }),
          /* @__PURE__ */ jsx6(MeterStack2, { children: summary.other.map((row) => /* @__PURE__ */ jsx6(
            ResourceLedgerRow,
            {
              row,
              ship,
              modelled: modelledRow(row, modelled),
              identityColor: resourceColors.get(row.name)
            },
            row.name
          )) })
        ] }, "other"),
        summary.wear.length > 0 && /* @__PURE__ */ jsxs6(Section2, { children: [
          /* @__PURE__ */ jsx6(SectionHead, { label: "Wear" }),
          /* @__PURE__ */ jsx6(MeterStack2, { children: summary.wear.map((w) => /* @__PURE__ */ jsx6(
            Meter2,
            {
              label: w.process,
              value: fill(w.fraction),
              tone: wearTone(w, utNow),
              valueLabel: wearValueLabel(w, utNow)
            },
            w.name
          )) })
        ] }, "wear"),
        /* @__PURE__ */ jsxs6(Section2, { children: [
          /* @__PURE__ */ jsx6(
            SectionHead,
            {
              label: "Habitat",
              value: pressurized === null ? NULL_DISPLAY3 : pressurized ? "Pressurized" : "Unpressurized",
              detail: habitat?.pressureKpa ? /* @__PURE__ */ jsx6(Unit3, { value: habitat.pressureKpa, decimals: 1 }) : void 0,
              tone: pressurized === null ? "neutral" : pressurized ? "go" : "warn"
            }
          ),
          /* @__PURE__ */ jsxs6(Grid, { minColWidth: "10rem", gap: "related-comfortable", children: [
            /* @__PURE__ */ jsx6(
              Meter2,
              {
                label: "Comfort",
                value: fill(comfort),
                tone: comfort !== null && comfort < 0.25 ? "warn" : "neutral"
              }
            ),
            /* @__PURE__ */ jsx6(
              Meter2,
              {
                label: "Living space",
                value: fill(magnitudeOf6(habitat?.livingSpace)),
                tone: "neutral"
              }
            ),
            /* @__PURE__ */ jsx6(
              Meter2,
              {
                label: "CO2 poisoning",
                value: fill(poisoning),
                tone: poisoning !== null && poisoning >= 0.5 ? "nogo" : "neutral"
              }
            )
          ] })
        ] }, "habitat"),
        /* @__PURE__ */ jsxs6(Section2, { children: [
          /* @__PURE__ */ jsx6(
            SectionHead,
            {
              label: "Processes",
              value: held ? "run state held" : processSummary,
              tone: held ? void 0 : brokenCount > 0 ? "nogo" : unknownCount > 0 ? "warn" : "go"
            }
          ),
          /* @__PURE__ */ jsx6(Stack5, { children: processes.map((p) => /* @__PURE__ */ jsxs6(Cluster5, { justify: "between", children: [
            /* @__PURE__ */ jsx6(Text5, { size: "xs", children: p.name }),
            held ? /* @__PURE__ */ jsx6(Badge4, { tone: "info", size: "sm", children: "held" }) : /* @__PURE__ */ jsx6(Badge4, { tone: processSeverity(p.state), size: "sm", children: p.state })
          ] }, p.id)) })
        ] }, "processes"),
        /* This package's own GreenhouseSection fills this slot, self-registering
           into `ship-systems.life-support` via the side-effect import above.
           `AugmentSlot` renders a fragment, so each bound augment becomes its
           own item of the section grid and flows beside the host's sections. */
        /* @__PURE__ */ jsx6(
          AugmentSlot,
          {
            name: "ship-systems.life-support",
            props: { greenhouses, ambientRadiationRadPerSecond, held }
          },
          "life-support"
        ),
        /* @__PURE__ */ jsx6(Section2, { full: true, children: /* @__PURE__ */ jsx6(DiagnosticsButtons, {}) }, "diagnostics")
      ]
    }
  );
}
function SectionHead({
  label,
  value: value15,
  detail,
  tone
}) {
  return (
    // Wraps so a long reading drops under its label at the smallest tile
    // instead of running past the right edge.
    /* @__PURE__ */ jsxs6(Cluster5, { justify: "between", align: "baseline", wrap: true, children: [
      /* @__PURE__ */ jsx6(Text5, { level: "muted", size: "xs", children: label.toUpperCase() }),
      (value15 !== void 0 || detail !== void 0) && /* @__PURE__ */ jsxs6(Cluster5, { justify: "end", align: "baseline", wrap: true, children: [
        value15 !== void 0 && // `neutral` is a Meter/Badge tone, not a Text one: a resting
        // section reading renders in the same muted text as the label.
        /* @__PURE__ */ jsx6(
          Text5,
          {
            tone: tone === void 0 || tone === "neutral" ? void 0 : tone,
            level: "muted",
            size: "xs",
            children: value15
          }
        ),
        detail !== void 0 && /* @__PURE__ */ jsx6(Text5, { level: "muted", size: "xs", children: detail })
      ] })
    ] })
  );
}
function ResourceLedgerRow({
  row,
  ship,
  modelled,
  identityColor
}) {
  const utNow = useContext(ViewUtContext);
  const ledger = useMemo2(
    () => buildLedger({
      resource: row.name,
      profile: ship.profile,
      lifeSupport: ship.lifeSupport,
      crew: ship.crew
    }),
    [row.name, ship.profile, ship.lifeSupport, ship.crew]
  );
  return (
    // No title: the Meter below already carries the resource's name and its
    // accessible name, so a heading above it would say the same word twice.
    // The testid is the escape hatch a test needs to reach THIS row's own card
    // and assert its identity tab, there being no role or label of its own.
    /* @__PURE__ */ jsx6(
      Card,
      {
        identityColor,
        "data-testid": `resource-card-${row.name}`,
        children: /* @__PURE__ */ jsxs6(Stack5, { children: [
          /* @__PURE__ */ jsx6(
            Meter2,
            {
              label: row.displayName,
              value: fill(row.fraction),
              tone: toneForRow(row, utNow),
              valueLabel: rowValueLabel(row, utNow, modelled),
              valueLabelNode: /* @__PURE__ */ jsx6(RowValueDisplay, { row, modelled })
            }
          ),
          row.role === "downstream" && row.blockedBy.length > 0 && /* @__PURE__ */ jsx6(Text5, { tone: "warn", size: "xs", children: /* @__PURE__ */ jsx6(
            LimitedByMessage,
            {
              subjectDisplayName: row.displayName,
              blockedBy: row.blockedBy,
              row
            }
          ) }),
          /* @__PURE__ */ jsx6(
            Disclosure,
            {
              variant: "inline",
              asButton: true,
              buttonSize: "sm",
              label: null,
              "aria-label": `Show rate breakdown for ${row.displayName}`,
              children: /* @__PURE__ */ jsx6(LedgerBody, { ledger })
            }
          )
        ] })
      }
    )
  );
}
function LimitedByMessage({
  subjectDisplayName,
  blockedBy,
  row
}) {
  const utNow = useContext(ViewUtContext);
  return /* @__PURE__ */ jsxs6(Fragment2, { children: [
    subjectDisplayName,
    " is being limited by ",
    blockedBy.join(", "),
    ".",
    row !== void 0 && secondsToFloor(row, utNow) !== null && /* @__PURE__ */ jsxs6(Fragment2, { children: [
      " ",
      subjectDisplayName,
      " ",
      /* @__PURE__ */ jsx6(CrossingTime, { row, approx: true })
    ] })
  ] });
}
function LedgerBody({ ledger }) {
  const ledgerReading = useContext(LedgerReadingContext);
  const marking = heldMarking(ledgerReading);
  const hasResidual = ledger.residual !== void 0 && Math.abs(ledger.residual) > 1e-6;
  const maxAbsRate = value5(
    "units/s",
    Math.max(0, ...ledger.terms.map((t) => Math.abs(t.ratePerSecond)))
  );
  return (
    // No `minWidth`: a fixed floor forces this panel wider than the row that
    // hosts it, spilling the ledger past the widget's right edge at any width
    // narrower than the floor. `width: 100%` sizes it to whatever the accordion
    // panel actually has, at every panel width down to minSize.
    /* @__PURE__ */ jsxs6(Stack5, { style: { width: "100%", minWidth: 0 }, children: [
      ledger.terms.length === 0 ? /* @__PURE__ */ jsx6(Text5, { level: "muted", size: "xs", children: "No modelled sources" }) : ledger.terms.map((term) => (
        // `wrap`: the rate ("-0.01/s") is one unbreakable token (no space
        // for the browser's own text-wrap to catch), so once the term
        // NAME has shrunk as far as ITS wrapping allows, the rate has
        // nowhere left to shrink to. Flex-wrapping the row lets the
        // trailing group drop to a line of its own at the narrowest panel
        // widths instead of forcing the row, and everything above it, wider
        // than the panel: the overflow this function's own doc comment
        // describes.
        /* @__PURE__ */ jsxs6(
          Cluster5,
          {
            justify: "between",
            wrap: true,
            children: [
              /* @__PURE__ */ jsx6(Text5, { size: "xs", children: term.name }),
              /* @__PURE__ */ jsxs6(Cluster5, { justify: "start", children: [
                /* @__PURE__ */ jsx6(
                  DivergingBar,
                  {
                    value: value5("units/s", term.ratePerSecond),
                    maxAbs: maxAbsRate
                  }
                ),
                /* @__PURE__ */ jsx6(Text5, { size: "xs", children: marking === null ? formatRate(term.ratePerSecond) : /* @__PURE__ */ jsx6(HeldFigure, { caption: marking.caption, kind: marking.kind, children: formatRate(term.ratePerSecond) }) })
              ] })
            ]
          },
          `${term.kind}-${term.name}-${term.flightId ?? ""}`
        )
      )),
      /* @__PURE__ */ jsx6(Divider, {}),
      /* @__PURE__ */ jsxs6(Cluster5, { justify: "between", wrap: true, children: [
        /* @__PURE__ */ jsx6(Text5, { level: "muted", size: "xs", children: "Net (derived)" }),
        /* @__PURE__ */ jsx6(Text5, { size: "xs", children: formatRate(ledger.derivedNet) })
      ] }),
      ledger.reportedNet !== void 0 && /* @__PURE__ */ jsxs6(Cluster5, { justify: "between", wrap: true, children: [
        /* @__PURE__ */ jsx6(Text5, { level: "muted", size: "xs", children: "Reported" }),
        /* @__PURE__ */ jsx6(Text5, { size: "xs", children: formatRate(ledger.reportedNet) })
      ] }),
      hasResidual && ledger.residual !== void 0 && // Same near-black-on-dark landmine as the row footnote above: the
      // `-fg-muted` override keeps this readable on the panel surface.
      // Every term above is already scaled by Kerbalism's own live modifier
      // product (envModifier/ruleEnvModifiers), so this residual is not
      // "modifiers we didn't model": it is a genuine model-vs-reality gap
      // (timewarp catch-up between samples, a consumer this ledger does not
      // enumerate) and is worth keeping visible as exactly that, never
      // hidden.
      /* @__PURE__ */ jsxs6(Text5, { tone: "warn", size: "xs", children: [
        "Residual ",
        formatRate(ledger.residual),
        " (unaccounted)"
      ] })
    ] })
  );
}
registerComponent({
  id: "ship-systems",
  name: "Ship Systems",
  description: "Kerbalism resources, habitat, wear and radiation for your vessel.",
  tags: ["telemetry", "kerbalism"],
  defaultSize: { w: 12, h: 24 },
  minSize: { w: 4, h: 5 },
  component: ShipSystemsComponent,
  dataRequirements: [
    "kerbalism.profile",
    "kerbalism.lifesupport",
    "vessel.resources",
    "vessel.crew",
    "vessel.identity"
  ],
  channels: [
    "kerbalism.profile",
    "kerbalism.lifesupport",
    "vessel.resources",
    "vessel.crew",
    "vessel.identity"
  ],
  defaultConfig: {},
  actions: [],
  // The slot the Greenhouse augment fills, now named for the widget that
  // actually hosts it. It carried the deleted LifeSupportSystems widget's
  // `life-support.` prefix until the rename, which matched no registered
  // component id, so `${componentId}.${segment}` could never derive it.
  augmentSlots: ["ship-systems.life-support"],
  owner: KERBALISM
});

// src/ShipSystems/badge.ts
import { heldGradeOf } from "@ksp-gonogo/ui-kit";
function statusBadges(ship, held) {
  if (!ship) return null;
  const grade = heldGradeOf(held);
  const marked = grade === void 0 ? {} : { held: grade };
  const { causes, supplies } = ship.summary;
  const rootCause = causes[0];
  if (rootCause !== void 0) {
    return [
      {
        id: "ship-systems-status",
        label: `${rootCause.displayName} critical`,
        tone: "nogo",
        ...marked
      }
    ];
  }
  const low = supplies.find((row) => row.belowLowThreshold === true);
  if (low !== void 0) {
    return [
      {
        id: "ship-systems-status",
        label: `${low.displayName} low`,
        tone: "warn",
        ...marked
      }
    ];
  }
  return null;
}
KERBALISM.registerContribution({
  id: "ship-systems-badge",
  contributes: "ship-systems.badges",
  deps: [SHIP_SYSTEMS],
  requires: "kerbalism",
  /*
   * The processor answers with currency, so its answer is unwrapped here. Both
   * value-bearing arms: a badge drawn from a held summary is still the last
   * real verdict, and the panel says separately that its figures are dated.
   */
  compute: (topics) => {
    const reading = topics[SHIP_SYSTEMS.id];
    return statusBadges(
      reading?.state === "observed" || reading?.state === "held" ? reading.value : void 0,
      reading
    );
  }
});

// src/Planning/index.ts
import { registerAugment as registerAugment3, registerPredictionModel } from "@ksp-gonogo/sitrep-sdk";

// src/Planning/model.ts
import { PREDICTION_DATA_TO_SEND } from "@ksp-gonogo/sitrep-sdk";
var KERBALISM_PLAN_MODEL = "kerbalism.supplies";
var STOCK_TRANSMISSION_GAP = "transmission-draw";
var REALANTENNAS_IDLE_MODEL = "realantennas.idle";
var CREW_LOST = "Crew lost";
var STRESS_RISING = "Stress rising, breakdowns possible";
var STRESS_HIGH = "High stress, breakdowns likely";
var STRESS_LIMIT = "Stress at its limit, a breakdown follows";
var FLAGGED_DATA = "kerbalism.drive.flagged";
var SENDING_BEGUN = "kerbalism.sending.begun";
var SENDING_DEVICE_OFF = "Data is not sent while the transmit device is off, and the plan does not switch it on";
var NO_SENDING_COST = "the antennas' sending draw is below their idle draw";
var SPIN_NOT_COUNTED = "A spinning habitat's firm floor is not counted in stress, so stress may be lower than predicted";
var CREW_WARNING = "Crew warning";
var CREW_DANGER = "Crew in danger";
function aboutKerbal(kerbal, words) {
  return kerbal ? `${kerbal}: ${words.charAt(0).toLowerCase()}${words.slice(1)}` : words;
}
var RECOVERY = 2e-3;
var PHYSICS_STEP = 0.02;
var SCANNER_STOPS_BELOW_NEED = 0.9;
var SCANNER_RESTARTS_AT = 0.25;
var deviceId = (partId, module, ordinal) => `device:${partId}:${module}:${ordinal}`;
var WASTE_AIR = "WasteAtmosphere";
var finite = (v) => {
  if (v === null || v === void 0) return void 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : void 0;
};
function crewPart(parts) {
  return parts.find((p) => p.modules.some((m) => /command/i.test(m))) ?? parts[0];
}
function modifiersOf(tokens, craft, skip) {
  const factors = [];
  const unsupported = [];
  let scale = 1;
  for (const token of tokens ?? []) {
    if (token === skip || token.startsWith("_")) continue;
    switch (token) {
      case "zerog":
        factors.push({ kind: "zero-g" });
        break;
      case "landed":
        factors.push({ kind: "landed" });
        break;
      case "breathable":
        factors.push({ kind: "breathable" });
        break;
      case "non_breathable":
        factors.push({ kind: "breathable", invert: true });
        break;
      case "per_capita":
        scale /= Math.max(craft.crew, 1);
        break;
      case "volume":
        scale *= craft.volume;
        break;
      case "surface":
        scale *= craft.surface;
        break;
      case "temperature":
        if (craft.temperature) factors.push(craft.temperature);
        else unsupported.push(token);
        break;
      case "radiation":
      case "shielding":
      case "living_space":
      case "comfort":
      case "pressure":
      case "poisoning":
        unsupported.push(token);
        break;
      default: {
        if (token.startsWith("inv:")) {
          const amount = craft.amountOf(token.slice(4));
          scale *= amount > Number.EPSILON ? 1 / amount : 0;
        } else scale *= craft.amountOf(token);
      }
    }
  }
  return { factors, scale, unsupported };
}
var titled = (name) => name.charAt(0).toUpperCase() + name.slice(1);
var SCANSAT_AVAILABLE = "scansat.available";
var scanCovered = (bit) => `scansat.covered.${bit}`;
function buildSuppliesModel(topics) {
  const spread = { used: false };
  const nominal = buildAt(topics, "nominal", spread, false);
  if (!nominal || !spread.used) return nominal;
  const least = buildAt(topics, "least", { used: false }, false);
  const most = buildAt(topics, "most", { used: false }, false);
  const model = least && most ? { ...nominal, bounds: { least, most } } : nominal;
  const linked = buildAt(topics, "nominal", { used: false }, true);
  const linkedLeast = linked && buildAt(topics, "least", { used: false }, true);
  const linkedMost = linked && buildAt(topics, "most", { used: false }, true);
  return linked && linkedLeast && linkedMost ? { ...model, linked: { ...linked, bounds: { least: linkedLeast, most: linkedMost } } } : model;
}
function buildAt(topics, end, spread, linked) {
  const profile = topics["kerbalism.profile"];
  const plan = topics["kerbalism.editorPlan"];
  const parts = plan?.scene === "flight" ? topics["vessel.parts"]?.parts : topics["editor.parts"]?.parts;
  if (!profile || !parts || parts.length === 0 || !plan) return null;
  const knownProfile = profile;
  const knownPlan = plan;
  const knownParts = parts;
  const resources = [];
  const processes = [];
  const gaps = /* @__PURE__ */ new Map();
  let antennasBilled = false;
  let idleOwned = false;
  let dataUnpredicted = false;
  let linkedSends = false;
  const watched = /* @__PURE__ */ new Set();
  const totals = /* @__PURE__ */ new Map();
  for (const p of parts)
    for (const [name, held] of Object.entries(p.resources ?? {})) {
      const seen = totals.get(name) ?? { amount: 0, capacity: 0 };
      seen.amount += finite(held.amount) ?? 0;
      seen.capacity += finite(held.maxAmount) ?? 0;
      totals.set(name, seen);
    }
  const stored = new Set(
    [...totals].flatMap(([name, t]) => t.capacity > 0 ? [name] : [])
  );
  const lethal = /* @__PURE__ */ new Map();
  const conditions = [];
  const switches = [];
  const gates = [];
  const stores = [];
  const environment = environmentOf(profile.environment);
  const crew = finite(plan.crewCount) ?? 0;
  const roster = plan.scene === "flight" && (topics["kerbalism.crew"]?.length ?? 0) > 0 ? topics["kerbalism.crew"] ?? [] : void 0;
  const carrier = crewPart(parts);
  const craft = {
    crew,
    /* The habitat's air capacity is in litres and its shielding capacity is its surface in square metres. */
    volume: (totals.get("Atmosphere")?.capacity ?? 0) / 1e3,
    surface: totals.get("Shielding")?.capacity ?? 0,
    amountOf: (resource) => totals.get(resource)?.amount ?? 0,
    temperature: environment ? {
      kind: "temperature-difference",
      survival: environment.survivalTemperature,
      range: finite(profile.environment?.survivalRange) ?? 0
    } : void 0
  };
  const shown = (resource) => profile.resources?.[resource]?.displayName || resource;
  const causeOf = (rule) => {
    if (rule.input)
      return `no ${shown(rule.input)} for ${(rule.title || rule.name || "the crew").toLowerCase()}`;
    if (rule.input === "" && rule.modifiers?.includes("poisoning"))
      return `${shown(WASTE_AIR)} is too high`;
    return void 0;
  };
  const unpredicted = (name) => {
    const label = `${titled(name ?? "A recipe")} is not predicted`;
    gaps.set(label, { id: `not-predicted.${name}`, label });
  };
  const levelOf = (kerbal, name, fatal) => {
    const problem = finite(
      kerbal?.rules?.find((r) => r.name === name)?.problem
    );
    return problem === void 0 ? void 0 : Math.min(1, problem / fatal);
  };
  const buildsTo = (rule, k, kerbal, gain = 1) => {
    const degeneration = finite(rule.degeneration);
    const fatal = finite(rule.fatalThreshold);
    const interval = finite(rule.interval) ?? 0;
    const every = interval > 0 ? interval : 1;
    if (rule.breakdown || degeneration === void 0 || degeneration <= 0 || fatal === void 0 || fatal <= 0 || k.scale <= 0)
      return void 0;
    const warning = finite(rule.warningThreshold);
    const danger = finite(rule.dangerThreshold);
    const cause = causeOf(rule);
    const marks = cause === void 0 ? [] : [
      ...warning !== void 0 && warning > 0 && warning < fatal ? [{ at: warning / fatal, mark: aboutKerbal(kerbal?.name ?? void 0, `${CREW_WARNING}, ${cause}`) }] : [],
      ...danger !== void 0 && danger > 0 && danger < fatal ? [{ at: danger / fatal, mark: aboutKerbal(kerbal?.name ?? void 0, `${CREW_DANGER}, ${cause}`) }] : []
    ];
    const level = levelOf(kerbal, rule.name, fatal);
    return {
      afterSeconds: fatal / (degeneration * k.scale * gain) * every,
      ...k.factors.length > 0 ? { scaledBy: k.factors } : {},
      recoversPerStep: RECOVERY,
      ...interval > 0 ? { recoveryStepAtLeast: interval } : {},
      ...marks.length > 0 ? { marks } : {},
      ...level !== void 0 ? { startsAt: level } : {}
    };
  };
  const drawers = (rule) => {
    if (!roster) return crew;
    let total = 0;
    for (const kerbal of roster) {
      const factor = finite(
        kerbal.rules?.find((r) => r.name === rule.name)?.drawFactor
      );
      if (factor !== void 0) {
        total += factor;
        continue;
      }
      const individuality = finite(rule.individuality);
      if (individuality === void 0) return void 0;
      spread.used = true;
      total += end === "least" ? 1 - individuality : end === "most" ? 1 + individuality : 1;
    }
    return total;
  };
  const consequencesOf = (rule, k) => {
    const cause = causeOf(rule);
    if (cause === void 0) return [];
    if (!roster) {
      const after = buildsTo(rule, k);
      return after ? [{ cause, after }] : [];
    }
    return roster.flatMap((kerbal) => {
      const gain = finite(
        kerbal.rules?.find((r) => r.name === rule.name)?.gainFactor
      );
      if (gain === void 0 || gain <= 0) {
        const label = `${titled(rule.title || rule.name || "A rule")} for ${kerbal.name ?? "a kerbal"} is not predicted`;
        gaps.set(label, { id: `not-predicted.${rule.name}.${kerbal.name}`, label });
        return [];
      }
      const after = buildsTo(rule, k, kerbal, gain);
      return after ? [{ kerbal: kerbal.name ?? void 0, cause, after }] : [];
    });
  };
  if (crew > 0 && carrier)
    for (const rule of profile.rules ?? []) {
      if (rule.input === null || rule.input === void 0) {
        const label = `${titled(rule.title || rule.name || "A rule")} is not known, as its input was not read`;
        gaps.set(label, { id: `input-not-read.${rule.name}`, label });
        continue;
      }
      if (!rule.input) {
        poisoning(rule);
        continue;
      }
      const rate = finite(rule.ratePerSecond);
      if (rate === void 0 || rate <= 0) continue;
      if (rule.modifiers?.includes("volume") && craft.volume <= 0) continue;
      const k = modifiersOf(rule.modifiers, craft);
      if (k.unsupported.length > 0) {
        unpredicted(rule.title || rule.name);
        continue;
      }
      const drawing = drawers(rule);
      if (drawing === void 0) {
        const label = `${titled(rule.title || rule.name || "A rule")} is not known, as a kerbal's own draw and the rule's spread were not read`;
        gaps.set(label, { id: `draw-not-read.${rule.name}`, label });
        continue;
      }
      const draw = rate * drawing * k.scale;
      const ratio = finite(rule.ratio);
      if (rule.output && ratio === void 0) {
        const label = `${titled(rule.title || rule.name || "A rule")} is not known, as what it makes of its input was not read`;
        gaps.set(label, { id: `ratio-not-read.${rule.name}`, label });
        continue;
      }
      if (rule.output && ratio !== void 0 && ratio > 0)
        processes.push({
          partId: carrier.id,
          inputs: { [rule.input]: draw },
          outputs: { [rule.output]: draw * ratio },
          dumps: [rule.output],
          ...k.factors.length > 0 ? { factors: k.factors } : {}
        });
      else if (k.factors.length > 0)
        processes.push({
          partId: carrier.id,
          inputs: { [rule.input]: draw },
          outputs: {},
          factors: k.factors
        });
      else
        resources.push({
          partId: carrier.id,
          resource: rule.input,
          perSecond: -draw
        });
      watched.add(rule.input);
      const builds = consequencesOf(rule, k);
      if (builds.length > 0 && !lethal.has(rule.input))
        lethal.set(rule.input, builds);
    }
  function stress(rule) {
    const environment2 = knownProfile.environment;
    const name = titled(rule.title || rule.name || "A rule");
    const notKnown = (what, verb = "was") => {
      const label = `${name} is not known, as ${what} ${verb} not read`;
      gaps.set(label, { id: `stress-not-known.${what}`, label });
    };
    if (environment2?.stressBreakdowns === false) return;
    if (environment2?.stressBreakdowns === void 0 || environment2.stressBreakdowns === null)
      return notKnown("the save's breakdown setting");
    const tokens = rule.modifiers ?? [];
    const k = modifiersOf(
      tokens.filter(
        (t) => t !== "living_space" && t !== "comfort" && t !== "pressure"
      ),
      craft
    );
    if (k.unsupported.length > 0) return unpredicted(rule.title || rule.name);
    let scale = k.scale;
    const factors = [...k.factors];
    if (tokens.includes("living_space")) {
      const ideal = finite(environment2.comfortLivingSpace);
      if (ideal === void 0 || ideal <= 0)
        return notKnown("the save's ideal living space");
      const kerbals = Math.max(roster?.length ?? crew, 1);
      scale /= Math.min(1, Math.max(0.1, craft.volume / kerbals / ideal));
    }
    if (tokens.includes("comfort")) {
      const weights = {
        firmGround: finite(environment2.comfortFirmGround),
        notAlone: finite(environment2.comfortNotAlone),
        callHome: finite(environment2.comfortCallHome),
        exercise: finite(environment2.comfortExercise),
        panorama: finite(environment2.comfortPanorama),
        plants: finite(environment2.comfortPlants)
      };
      if (Object.values(weights).some((w) => w === void 0))
        return notKnown("the save's comfort settings", "were");
      const bonuses = knownPlan.comfortBonuses;
      const hasComms = knownPlan.hasComms;
      const ring = knownPlan.gravityRingDeployed;
      if (!bonuses || hasComms === void 0 || hasComms === null || ring === void 0 || ring === null)
        return notKnown("the craft's comfort modules", "were");
      const has = (b) => bonuses.includes(b);
      const base = 0.1 + ((roster?.length ?? crew) > 1 ? weights.notAlone ?? 0 : 0) + (hasComms || has("call-home") ? weights.callHome ?? 0 : 0) + (has("exercise") ? weights.exercise ?? 0 : 0) + (has("panorama") ? weights.panorama ?? 0 : 0) + (has("plants") ? weights.plants ?? 0 : 0);
      const clamp2 = (c) => Math.min(1, Math.max(0.1, c));
      const firm = has("firm-ground") || ring === true;
      const flying = clamp2(base + (firm ? weights.firmGround ?? 0 : 0));
      if (firm) scale /= flying;
      else
        factors.push({
          kind: "landed",
          valueWhere: 1 / clamp2(base + (weights.firmGround ?? 0)),
          valueElsewhere: 1 / flying
        });
    }
    if (tokens.includes("pressure")) {
      const factor = finite(environment2.pressureFactor);
      if (factor === void 0) return notKnown("the profile's pressure factor");
      const makesAir = (knownProfile.processes ?? []).some((d) => {
        if (!((finite(d.outputs?.Atmosphere) ?? 0) > 0)) return false;
        const gate = d.modifiers?.find((m) => m.startsWith("_"));
        if (!gate) return true;
        return (knownPlan.processes ?? []).some(
          (r) => r.resource === gate && r.running === true && (finite(
            knownParts.find((p) => p.id === r.partId)?.resources?.[gate]?.maxAmount
          ) ?? 0) > 0
        );
      });
      if (!makesAir)
        factors.push({
          kind: "breathable",
          valueWhere: 1,
          valueElsewhere: factor
        });
    }
    const bonus = finite(environment2.stressExperienceBonus);
    if (!roster && bonus === void 0)
      return notKnown("the save's stress experience bonus");
    const experience = end === "least" ? 0 : end === "most" ? 5 : 2.5;
    const resistance = roster ? 1 : 1 + experience * (bonus ?? 0);
    if (!roster && (bonus ?? 0) > 0) spread.used = true;
    if (roster && tokens.includes("comfort")) {
      const label = SPIN_NOT_COUNTED;
      gaps.set(label, { id: "stress-spin-firm-ground", label });
    }
    const degeneration = finite(rule.degeneration);
    const fatal = finite(rule.fatalThreshold);
    const warning = finite(rule.warningThreshold);
    const danger = finite(rule.dangerThreshold);
    const interval = finite(rule.interval) ?? 0;
    const every = interval > 0 ? interval : 1;
    if (degeneration === void 0 || degeneration <= 0 || fatal === void 0 || fatal <= 0 || scale <= 0)
      return unpredicted(rule.title || rule.name);
    const entries = [];
    if (roster)
      for (const kerbal of roster) {
        const gain = finite(
          kerbal.rules?.find((r) => r.name === rule.name)?.gainFactor
        );
        if (gain === void 0 || gain <= 0) {
          const label = `${name} for ${kerbal.name ?? "a kerbal"} is not known, as the kerbal's own gain was not read`;
          gaps.set(label, { id: `stress-gain.${kerbal.name}`, label });
          continue;
        }
        entries.push({
          kerbal: kerbal.name ?? void 0,
          gain,
          level: levelOf(kerbal, rule.name, fatal)
        });
      }
    else entries.push({ gain: 1 / resistance });
    for (const { kerbal, gain, level } of entries) {
      const said = (words) => aboutKerbal(kerbal, words);
      conditions.push({
        id: kerbal ? `stress.${kerbal}` : "stress",
        /* No resource is behind it: it holds at every moment of the flight. */
        resource: "_stress",
        atOrAbove: -1,
        atOrBelow: 1e18,
        effects: [],
        followedBy: {
          afterSeconds: fatal / (degeneration * scale * gain) * every,
          ...factors.length > 0 ? { scaledBy: factors } : {},
          ...level !== void 0 ? { startsAt: level } : {},
          marks: [
            ...warning !== void 0 && warning > 0 && warning < fatal ? [{ at: warning / fatal, mark: said(STRESS_RISING) }] : [],
            ...danger !== void 0 && danger > 0 && danger < fatal ? [{ at: danger / fatal, mark: said(STRESS_HIGH) }] : []
          ],
          mark: said(STRESS_LIMIT),
          /* A breakdown is not the crew lost, so the limit is a caution. */
          tone: "caution"
        }
      });
    }
  }
  function poisoning(rule) {
    if (rule.breakdown) {
      stress(rule);
      return;
    }
    if (!rule.modifiers?.includes("poisoning")) {
      unpredicted(rule.title || rule.name);
      return;
    }
    const air = totals.get("Atmosphere")?.capacity ?? 0;
    if (air <= 0) return;
    const sealed = knownPlan.habitats?.map((h) => h.pressurizable);
    if (sealed?.length && sealed.every((can) => can === false)) return;
    if (!sealed || sealed.some((can) => can !== true)) {
      unpredicted(rule.title || rule.name);
      return;
    }
    const threshold = finite(profile?.environment?.poisoningThreshold);
    const factor = finite(profile?.environment?.poisoningFactor);
    const k = modifiersOf(rule.modifiers, craft, "poisoning");
    const builds = consequencesOf(rule, k);
    if (threshold === void 0 || factor !== 0 || k.unsupported.length > 0 || builds.length === 0) {
      if (builds.length === 0 && roster && k.unsupported.length === 0) return;
      unpredicted(rule.title || rule.name);
      return;
    }
    const over = threshold * air;
    for (const { kerbal, cause, after } of builds)
      conditions.push({
        id: kerbal ? `poisoned.${rule.name}.${kerbal}` : `poisoned.${rule.name}`,
        resource: WASTE_AIR,
        atOrBelow: Math.max(totals.get(WASTE_AIR)?.capacity ?? 0, over),
        atOrAbove: over,
        effects: [],
        followedBy: {
          ...after,
          mark: aboutKerbal(kerbal, `${CREW_LOST}, ${cause}`)
        }
      });
  }
  const recipe = (definition, partId, capacity, valveIndex, token, device) => {
    const k = modifiersOf(definition.modifiers, craft, token);
    if (k.unsupported.length > 0) {
      unpredicted(definition.title || definition.name);
      return;
    }
    const scaled = (rates) => Object.fromEntries(
      Object.entries(rates ?? {}).flatMap(([resource, rate]) => {
        const perUnit = finite(rate);
        return perUnit ? [[resource, perUnit * capacity * k.scale]] : [];
      })
    );
    const inputs = scaled(definition.inputs);
    const outputs = scaled(definition.outputs);
    const valve = definition.dumpValves?.[valveIndex];
    const dumps = definition.dumpAlways ? Object.keys(outputs) : valve ? valve.split("&") : [];
    processes.push({
      partId,
      inputs,
      outputs,
      dumps,
      ...k.factors.length > 0 ? { factors: k.factors } : {},
      ...device ? { switch: device } : {}
    });
    for (const resource of Object.keys(inputs))
      if (stored.has(resource)) watched.add(resource);
  };
  for (const running of plan.processes ?? []) {
    if (!running.partId || !running.resource) continue;
    const part = parts.find((p) => p.id === running.partId);
    const capacity = finite(part?.resources?.[running.resource]?.maxAmount);
    const definition = (profile.processes ?? []).find(
      (p) => p.modifiers?.includes(running.resource ?? "")
    );
    if (!part || !capacity || capacity <= 0 || !definition) continue;
    const device = deviceId(
      part.id,
      running.module || "ProcessController",
      Number(running.ordinal ?? 0)
    );
    switches.push({
      id: device,
      partId: part.id,
      label: definition.title || titled(definition.name ?? running.resource),
      ...typeof running.running === "boolean" ? { initially: running.running } : {},
      ...running.actionLabel ? { actions: [{ label: running.actionLabel, sets: "toggle" }] } : {}
    });
    recipe(
      definition,
      part.id,
      capacity,
      Number(running.valveIndex ?? 0),
      running.resource,
      device
    );
  }
  if (carrier) {
    for (const definition of profile.processes ?? [])
      if (!definition.modifiers?.some((m) => m.startsWith("_")))
        recipe(definition, carrier.id, 1, 0);
  }
  for (const device of plan.devices ?? []) {
    const part = parts.find((p) => p.id === device.partId);
    if (!part || !device.module) continue;
    const draw = finite(device.ecRate);
    const label = device.title || device.module;
    const ordinal = finite(device.ordinal);
    if (draw === void 0 || !device.device || ordinal === void 0) {
      unpredicted(label);
      continue;
    }
    if (draw <= 0) continue;
    const id = deviceId(part.id, device.device, ordinal);
    const scanner = device.module === "KerbalismScansat";
    if (device.module === "Deploy") {
      gearWhileMoving(device, part.id, label, id, draw);
      continue;
    }
    switches.push({
      id,
      partId: part.id,
      label,
      ...typeof device.running === "boolean" ? { initially: device.running } : {},
      ...device.actionLabel ? { actions: [{ label: device.actionLabel, sets: "toggle" }] } : {},
      ...scanner ? {
        stopsWhenShort: {
          resource: "ElectricCharge",
          stopsAtOrBelow: SCANNER_STOPS_BELOW_NEED * draw * PHYSICS_STEP,
          restartsAtShare: SCANNER_RESTARTS_AT
        }
      } : {},
      /*
       * KerbalismScansat.cs HaltForStorage: a scanner whose megabytes do not
       * fit on the drives is stopped, and does not hear a stop meanwhile. What
       * did not fit stays owed (ScanCoverageStore's pending size) and goes
       * onto the drives as they empty, and the scanner starts again once none
       * is owed. The drives' data is counted only in the variant flown with
       * the link's rate.
       */
      ...scanner && linked ? {
        stopsWhenFull: {
          resource: PREDICTION_DATA_TO_SEND,
          ...finite(device.scanType) === void 0 ? {} : { owed: scanCovered(finite(device.scanType) ?? 0) }
        }
      } : {},
      ...scanner ? {
        stopsBecause: {
          short: "not enough charge",
          ...linked ? { full: "drives full" } : {}
        }
      } : {}
    });
    if (device.module === "Harvester") {
      drill(device, part.id, label, id, draw);
      continue;
    }
    if (device.module === "Greenhouse") {
      processes.push({
        partId: part.id,
        inputs: { ElectricCharge: draw },
        outputs: {},
        switch: id,
        notKnownWhile: []
      });
      gaps.set("greenhouse", {
        id: "kerbalism.greenhouse",
        label: "Greenhouse crops are not predicted"
      });
      continue;
    }
    if (device.module === "Laboratory") {
      if (device.researcherAboard !== false)
        processes.push({
          partId: part.id,
          inputs: { ElectricCharge: draw },
          outputs: {},
          switch: id,
          notKnownWhile: []
        });
      continue;
    }
    resources.push({
      partId: part.id,
      resource: "ElectricCharge",
      perSecond: -draw,
      switch: id
    });
  }
  function oceans() {
    const bodies = Object.entries(profile?.environment?.bodies ?? {});
    if (bodies.length === 0 || bodies.some(([, b]) => typeof b.ocean !== "boolean"))
      return void 0;
    return bodies.flatMap(([name, b]) => b.ocean ? [name] : []);
  }
  function drill(device, partId, label, id, draw) {
    const kind = finite(device.harvestType);
    const minPressure = finite(device.minPressure) ?? 0;
    const where = kind === 0 ? { landed: true } : kind === 1 ? oceans() === void 0 ? void 0 : { bodyIn: oceans(), altitudeMax: 0 } : kind === 2 ? { inAtmosphere: true, staticPressureMin: minPressure } : kind === 3 ? { inAtmosphere: false } : void 0;
    if (kind === 4) return;
    if (!where) {
      unpredicted(label);
      return;
    }
    const deployOrdinal = finite(device.deployOrdinal);
    const deploy = device.deployDevice && deployOrdinal !== void 0 ? deviceId(partId, device.deployDevice, deployOrdinal) : void 0;
    if (deploy)
      switches.push({
        id: deploy,
        partId,
        label,
        ...typeof device.deployed === "boolean" ? { initially: device.deployed } : {},
        ...(device.deployActions ?? []).length > 0 ? {
          actions: (device.deployActions ?? []).flatMap(
            (a) => a.label && (a.sets === "on" || a.sets === "off" || a.sets === "toggle") ? [{ label: a.label, sets: a.sets }] : []
          )
        } : {}
      });
    const gate = `drill.${id}`;
    gates.push({ id: gate, label, anyOf: [where] });
    processes.push({
      partId,
      inputs: { ElectricCharge: draw },
      outputs: {},
      switch: id,
      ...deploy ? { alsoSwitches: [deploy] } : {},
      gate,
      notKnownWhile: []
    });
  }
  function gearWhileMoving(device, partId, label, id, draw) {
    const wheel = topics["editor.physics"]?.parts?.find(
      (p) => p.id === partId
    )?.wheel;
    const deploy = finite(wheel?.deploySeconds);
    const retract = finite(wheel?.retractSeconds);
    if (deploy === void 0 || retract === void 0 || deploy !== retract) {
      unpredicted(label);
      return;
    }
    switches.push({
      id,
      partId,
      label,
      ...typeof device.running === "boolean" ? { initially: device.running } : {},
      whileChanging: {
        resource: "ElectricCharge",
        perSecond: -draw,
        seconds: deploy
      }
    });
  }
  for (const experiment of plan.experiments ?? [])
    experimentDraw(experiment);
  function experimentDraw(experiment) {
    const part = parts?.find((p) => p.id === experiment.partId);
    const draw = finite(experiment.ecRate);
    const ordinal = finite(experiment.ordinal);
    const label = experiment.title || "Experiment";
    if (!part || ordinal === void 0) return;
    if (draw === void 0) {
      unpredicted(label);
      return;
    }
    const id = deviceId(part.id, "Experiment", ordinal);
    const state = experiment.state;
    switches.push({
      id,
      partId: part.id,
      label,
      ...state === "Stopped" || state === "Broken" ? { initially: false } : state === "Running" || state === "Forced" ? { initially: true } : {},
      ...(experiment.actions ?? []).length > 0 ? {
        actions: (experiment.actions ?? []).flatMap(
          (a) => a.label && (a.sets === "on" || a.sets === "off") ? [{ label: a.label, sets: a.sets }] : []
        )
      } : {}
    });
    if (state === "Broken") return;
    const notKnown = (why) => {
      dataUnpredicted = true;
      gaps.set(`experiment.${id}`, {
        id: `kerbalism.experiment.${id}`,
        label: `${label} needs ${why}, which is not predicted`
      });
      processes.push({
        partId: part.id,
        inputs: { ElectricCharge: Math.max(draw, 0) },
        outputs: {},
        switch: id,
        notKnownWhile: []
      });
    };
    const needs = requirementFacts(experiment);
    if (needs.unknown.length > 0) {
      notKnown(needs.unknown.join(", "));
      return;
    }
    const size = finite(experiment.dataSize);
    const seconds2 = finite(experiment.fullResultSeconds);
    const subjects = experiment.subjects;
    if (!subjects || size === void 0 || seconds2 === void 0 || seconds2 <= 0) {
      notKnown("its science subjects");
      return;
    }
    if (needs.never) return;
    const drive = driveStore(experiment.isSample === true);
    if (drive === void 0) {
      notKnown("the space on the craft's drives");
      return;
    }
    const rate = size / seconds2;
    let split = false;
    const noFigures = /* @__PURE__ */ new Set();
    for (const subject of subjects) {
      if (!subject.body || !subject.situation) continue;
      const where = situationTerm(subject.situation, subject.body);
      if (where === null) continue;
      if (where === void 0) {
        const body = subject.body;
        if (!noFigures.has(body)) {
          dataUnpredicted = true;
          noFigures.add(body);
          const unknownGate = `experiment.${id}.${body}.figures`;
          gates.push({ id: unknownGate, label, anyOf: [{ bodyIn: [body] }] });
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: Math.max(draw, 0) },
            outputs: {},
            switch: id,
            gate: unknownGate,
            notKnownWhile: []
          });
          gaps.set(unknownGate, {
            id: `kerbalism.experiment.${id}.${body}.figures`,
            label: `${label} needs the figures of ${body}, which are not predicted`
          });
        }
        continue;
      }
      const anyOf = needs.alternatives.map((alt) => ({ ...where, ...needs.all, ...alt }));
      const gate = `experiment.${id}.${subject.body}.${subject.situation}`;
      gates.push({ id: gate, label, anyOf });
      if (subject.biomeSplit !== false) {
        const rows = subject.biomes;
        const kind = subject.biomeKind;
        if (!rows || kind !== "map" && kind !== "virtual") {
          split = true;
          dataUnpredicted = true;
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: {},
            switch: id,
            gate,
            notKnownWhile: []
          });
          continue;
        }
        const hemisphere = kind === "virtual" ? virtualHemispheres(subject.situation, rows) : void 0;
        if (kind === "virtual" && hemisphere === void 0) {
          notKnown(
            `Kerbalism's biomes for ${subject.body} ${subject.situation}, which depend on radiation or reentry`
          );
          return;
        }
        const biomeStore = (biome) => `kerbalism.subject.${id}.${subject.body}.${subject.situation}.${biome}`;
        const dataLabel = (biome) => `${label} data in ${subject.body} ${biome}`;
        const filled = [];
        for (const row of rows) {
          if (!row.biome) continue;
          const remaining2 = finite(row.scienceRemaining);
          const max2 = finite(row.scienceMax);
          const toRecord2 = state === "Forced" ? size : remaining2 !== void 0 && max2 !== void 0 && max2 > 0 ? size * remaining2 / max2 : void 0;
          if (toRecord2 === void 0) {
            notKnown(`the science left in ${row.biome} of ${subject.body}`);
            return;
          }
          if (toRecord2 <= 0) continue;
          stores.push({
            resource: biomeStore(row.biome),
            capacity: toRecord2,
            label: dataLabel(row.biome)
          });
          filled.push(row.biome);
        }
        if (filled.length === 0) continue;
        const intoDrive = drive ? { [drive]: rate } : {};
        if (kind === "map") {
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: { [biomeStore("{biome}")]: rate, ...intoDrive },
            switch: id,
            gate
          });
          continue;
        }
        for (const h of hemisphere ?? []) {
          if (!filled.includes(h.biome)) continue;
          const holds = `${gate}.${h.biome}`;
          gates.push({
            id: holds,
            label,
            anyOf: anyOf.map((term) => ({ ...term, ...h.term }))
          });
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: { [biomeStore(h.biome)]: rate, ...intoDrive },
            switch: id,
            gate: holds
          });
        }
        if (hemisphere?.some((h) => h.unrecorded)) {
          dataUnpredicted = true;
          const holds = `${gate}.elsewhere`;
          gates.push({
            id: holds,
            label,
            anyOf: anyOf.map((term) => ({
              ...term,
              ...hemisphere?.find((h) => h.unrecorded)?.term
            }))
          });
          processes.push({
            partId: part.id,
            inputs: { ElectricCharge: draw },
            outputs: {},
            switch: id,
            gate: holds,
            notKnownWhile: []
          });
          gaps.set(`experiment.${id}.${subject.body}.${subject.situation}`, {
            id: `kerbalism.experiment.${id}.${subject.body}.${subject.situation}`,
            label: `${label} records into the biome of the map in the hemisphere it does not list, which is not predicted`
          });
        }
        continue;
      }
      const remaining = finite(subject.scienceRemaining);
      const max = finite(subject.scienceMax);
      const toRecord = state === "Forced" ? size : remaining !== void 0 && max !== void 0 && max > 0 ? size * remaining / max : void 0;
      if (toRecord === void 0) {
        notKnown(`the science left in ${subject.body}`);
        return;
      }
      if (toRecord <= 0) continue;
      const store = `kerbalism.subject.${id}.${subject.body}.${subject.situation}`;
      stores.push({ resource: store, capacity: toRecord, label: `${label} data` });
      processes.push({
        partId: part.id,
        inputs: { ElectricCharge: draw },
        outputs: { [store]: rate, ...drive ? { [drive]: rate } : {} },
        switch: id,
        gate
      });
    }
    if (split)
      gaps.set(`experiment.${id}.biomes`, {
        id: `kerbalism.experiment.${id}.biomes`,
        label: `${label} records each biome apart, which is not predicted`
      });
  }
  function virtualHemispheres(situation, rows) {
    const listed = rows.flatMap((r) => r.biome ? [r.biome] : []);
    const known = ["NorthernHemisphere", "SouthernHemisphere", "NoBiome"];
    if (listed.length === 0 || listed.some((b) => !known.includes(b)))
      return void 0;
    const space = situation.startsWith("InSpace") || situation === "Space";
    const ground = situation.startsWith("Srf") || situation === "Surface" || situation.startsWith("Flying");
    if (!space && !ground) return void 0;
    const north = space ? { latitudeAbove: 0 } : { latitudeNotMultipleOf: 90 };
    const south = space ? { latitudeAtOrBelow: 0 } : { latitudeMultipleOf: 90 };
    const hasNorth = listed.includes("NorthernHemisphere");
    const hasSouth = listed.includes("SouthernHemisphere");
    const none = listed.includes("NoBiome");
    const out = [];
    if (hasNorth) out.push({ biome: "NorthernHemisphere", term: north });
    if (hasSouth) out.push({ biome: "SouthernHemisphere", term: south });
    if (none && hasNorth && !hasSouth)
      out.push({ biome: "NoBiome", term: south });
    else if (none && hasSouth && !hasNorth)
      out.push({ biome: "NoBiome", term: north });
    else if (none && !hasNorth && !hasSouth)
      out.push({ biome: "NoBiome", term: {} });
    if (!none && hasNorth !== hasSouth)
      out.push({
        biome: hasNorth ? "SouthernHemisphere" : "NorthernHemisphere",
        term: hasNorth ? south : north,
        unrecorded: true
      });
    return out;
  }
  function transmission() {
    if (!carrier) return;
    antennasBilled = true;
    const unknown = (what, verb = "was") => {
      const label = `Data sent home is not known, as ${what} ${verb} not read`;
      gaps.set(label, { id: `transmission-not-known.${what}`, label });
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: 0 },
        outputs: {},
        notKnownWhile: []
      });
    };
    const inFlight = knownPlan.scene === "flight";
    const t = topics["kerbalism.transmission"];
    let idle;
    let active;
    let device;
    let flagged;
    let linkRate;
    let leastCost;
    if (inFlight) {
      if (!t) return unknown("the craft's transmission figures", "were");
      idle = finite(t.ecIdle);
      active = finite(t.ecActive);
      device = t.deviceTransmit;
      flagged = finite(t.flaggedData);
      linkRate = finite(t.dataRate);
    } else {
      if (knownPlan.antennasNotRead) {
        const label = `Data sent home is not known, as ${knownPlan.antennasNotRead}`;
        gaps.set(label, { id: "transmission-not-known.antennas", label });
        processes.push({
          partId: carrier.id,
          inputs: { ElectricCharge: 0 },
          outputs: {},
          notKnownWhile: []
        });
        return;
      }
      const raIdle = finite(knownPlan.realAntennasIdleDraw);
      if (raIdle !== void 0) {
        const most = finite(knownPlan.realAntennasSendingDrawMost);
        if (most === void 0) {
          if (raIdle === 0) {
            antennasBilled = false;
            idleOwned = true;
            return;
          }
          return unknown("the antennas' sending draw");
        }
        idle = raIdle;
        active = raIdle + most;
        leastCost = finite(knownPlan.realAntennasSendingDrawLeast);
        device = true;
        flagged = 0;
      } else {
        const sending = finite(knownPlan.antennaSendingDraw);
        const internal = finite(knownPlan.antennaInternalDraw);
        const env = knownProfile.environment;
        const activeFactor = finite(env?.transmitterActiveEcFactor);
        const passiveFactor = finite(env?.transmitterPassiveEcFactor);
        if (sending === void 0 || internal === void 0)
          return unknown("the antennas' draw");
        if (sending === 0 && internal === 0) {
          antennasBilled = false;
          return;
        }
        if (activeFactor === void 0 || passiveFactor === void 0)
          return unknown("the save's antenna draw settings", "were");
        idle = (internal + sending) * passiveFactor;
        active = sending * activeFactor;
        device = true;
        flagged = 0;
      }
    }
    if (idle === void 0) return unknown("the antennas' idle draw");
    if (active === void 0) return unknown("the antennas' sending draw");
    if (idle > 0)
      resources.push({
        partId: carrier.id,
        resource: "ElectricCharge",
        perSecond: -idle
      });
    if (device === false) {
      gaps.set("transmission.off", {
        id: "transmission.off",
        label: SENDING_DEVICE_OFF
      });
      return;
    }
    if (device === null || device === void 0)
      return unknown("whether the transmit device is on");
    const scanners = (knownPlan.devices ?? []).filter(
      (d) => d.module === "KerbalismScansat"
    );
    const producers = scanners.length > 0 || (knownPlan.experiments?.length ?? 0) > 0;
    if (flagged === 0 && !producers) return;
    const cost = active - idle;
    if (cost < 0) {
      const label = `Data sent home is not known, as ${NO_SENDING_COST}`;
      gaps.set(label, { id: "transmission-not-known.cost", label });
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: 0 },
        outputs: {},
        notKnownWhile: []
      });
      return;
    }
    spread.used = true;
    if (linked) {
      if (inFlight || flagged !== 0 || knownProfile.environment?.transmitScience !== true)
        return;
      const recorded = scanners.map((d) => {
        const ordinal = finite(d.ordinal);
        const size = finite(d.scanDataSize);
        const type = finite(d.scanType);
        return d.partId && d.device && ordinal !== void 0 && size !== void 0 && size > 0 && type !== void 0 && type > 0 ? { partId: d.partId, id: deviceId(d.partId, d.device, ordinal), size, type } : void 0;
      });
      if (scanners.length > 0 && (topics[SCANSAT_AVAILABLE] !== true || recorded.some((r) => r === void 0)))
        return;
      if (driveStore(false) !== PREDICTION_DATA_TO_SEND) return;
      for (const r of recorded)
        if (r)
          processes.push({
            partId: r.partId,
            inputs: { [scanCovered(r.type)]: 1 },
            outputs: { [PREDICTION_DATA_TO_SEND]: r.size / 100 },
            switch: r.id
          });
      processes.push({
        partId: carrier.id,
        inputs: {
          ElectricCharge: end === "least" ? leastCost ?? cost : cost,
          [PREDICTION_DATA_TO_SEND]: 1
        },
        /* A recipe that only draws is not held back by what it draws from, so it is given an output of nothing. */
        outputs: { ElectricCharge: 0 },
        inContact: true,
        perLinkRate: [PREDICTION_DATA_TO_SEND],
        whileRateNotKnown: end === "most" ? "full" : "stopped"
      });
      linkedSends = true;
      return;
    }
    if (end === "least") return;
    if (!producers && flagged !== void 0 && linkRate !== void 0 && linkRate > 0) {
      if (!stores.some((s) => s.resource === FLAGGED_DATA))
        stores.push({
          resource: FLAGGED_DATA,
          capacity: flagged,
          amount: flagged,
          label: "Data waiting to be sent"
        });
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: cost, [FLAGGED_DATA]: linkRate / 8e6 },
        outputs: {}
      });
      return;
    }
    if (end !== "most") return;
    const recorders = [
      ...scanners.map((d) => ({ partId: d.partId, device: d.device, ordinal: finite(d.ordinal) })),
      ...(knownPlan.experiments ?? []).map((e) => ({
        partId: e.partId,
        device: "Experiment",
        ordinal: finite(e.ordinal)
      }))
    ].map(
      (r) => r.partId && r.device && r.ordinal !== void 0 ? switches.find((s) => s.id === deviceId(r.partId, r.device, r.ordinal)) : void 0
    );
    const started = recorders.filter((r) => r !== void 0);
    if (flagged !== 0 || started.length < recorders.length) {
      processes.push({
        partId: carrier.id,
        inputs: { ElectricCharge: cost },
        outputs: {}
      });
      return;
    }
    stores.push({
      resource: SENDING_BEGUN,
      capacity: 1,
      label: "Whether sending home has started"
    });
    for (const recorder of started)
      processes.push({
        partId: recorder.partId,
        inputs: {},
        outputs: { [SENDING_BEGUN]: 1 },
        switch: recorder.id
      });
    processes.push({
      partId: carrier.id,
      inputs: { ElectricCharge: cost, [SENDING_BEGUN]: 0 },
      outputs: {},
      scaledBy: SENDING_BEGUN
    });
  }
  function driveStore(sample) {
    const resource = sample ? "kerbalism.drive.samples" : "kerbalism.drive.files";
    const unlimited = sample ? plan?.driveSampleUnlimited : plan?.driveFileUnlimited;
    const capacity = finite(sample ? plan?.driveSampleCapacity : plan?.driveFileCapacity);
    if (linked && !sample) {
      if (unlimited !== true && capacity === void 0) return void 0;
      if (!stores.some((s) => s.resource === PREDICTION_DATA_TO_SEND))
        stores.push({
          resource: PREDICTION_DATA_TO_SEND,
          capacity: unlimited === true ? Number.MAX_SAFE_INTEGER : capacity,
          label: "Data waiting to be sent"
        });
      return PREDICTION_DATA_TO_SEND;
    }
    if (unlimited === true) return null;
    if (capacity === void 0) return void 0;
    if (!stores.some((s) => s.resource === resource)) {
      stores.push({
        resource,
        capacity,
        label: sample ? "Samples on the drives" : "Data on the drives"
      });
      gaps.set("kerbalism.transmit", {
        id: "kerbalism.transmit",
        label: "Data sent home is not predicted, so the drives only fill"
      });
    }
    return resource;
  }
  function situationTerm(situation, name) {
    const body = profile?.environment?.bodies?.[name];
    if (!body) return void 0;
    const bodyIn = [name];
    const depth = finite(body.atmosphereDepth);
    const air = depth === void 0 ? void 0 : depth > 0;
    const flying = finite(body.flyingAltitudeThreshold);
    const space = finite(body.spaceAltitudeThreshold);
    switch (situation) {
      case "SrfLanded":
        if (typeof body.ocean !== "boolean") return void 0;
        return body.ocean ? { bodyIn, landed: true, altitudeMin: -5 } : { bodyIn, landed: true };
      case "SrfSplashed":
        if (typeof body.ocean !== "boolean") return void 0;
        return body.ocean ? { bodyIn, landed: true, altitudeMax: -5 } : null;
      case "Surface":
        return { bodyIn, landed: true };
      case "FlyingLow":
      case "FlyingHigh":
        if (air === void 0) return void 0;
        if (!air) return null;
        if (flying === void 0) return void 0;
        return {
          bodyIn,
          landed: false,
          inAtmosphere: true,
          ...situation === "FlyingLow" ? { altitudeMax: flying } : { altitudeMin: flying }
        };
      case "Flying":
        if (air === void 0) return void 0;
        return air ? { bodyIn, landed: false, inAtmosphere: true } : null;
      case "InSpaceLow":
      case "InSpaceHigh":
        if (space === void 0) return void 0;
        return {
          bodyIn,
          landed: false,
          inAtmosphere: false,
          ...situation === "InSpaceLow" ? { altitudeMax: space } : { altitudeMin: space }
        };
      case "Space":
        return { bodyIn, landed: false, inAtmosphere: false };
      case "BodyGlobal":
        return { bodyIn };
      default:
        return void 0;
    }
  }
  function requirementFacts(experiment) {
    const all = {};
    let alternatives = [{}];
    let never = false;
    const unknown = [];
    const facts = {
      AltitudeMin: "altitudeMin",
      AltitudeMax: "altitudeMax",
      AtmosphereAltMin: "atmosphereShareMin",
      AtmosphereAltMax: "atmosphereShareMax",
      TemperatureMin: "temperatureMin",
      TemperatureMax: "temperatureMax",
      AngularVelocityMax: "angularVelocityMax",
      SpeedMin: "airSpeedMin",
      SpeedMax: "airSpeedMax",
      SurfaceSpeedMin: "airSpeedMin",
      SurfaceSpeedMax: "airSpeedMax",
      VerticalSpeedMin: "verticalSpeedMin",
      VerticalSpeedMax: "verticalSpeedMax",
      DynamicPressureMin: "dynamicPressureMin",
      DynamicPressureMax: "dynamicPressureMax",
      StaticPressureMin: "staticPressureMin",
      StaticPressureMax: "staticPressureMax",
      AtmDensityMin: "densityMin",
      AtmDensityMax: "densityMax",
      OrbitMinInclination: "inclinationMin",
      OrbitMaxInclination: "inclinationMax",
      OrbitMinEccentricity: "eccentricityMin",
      OrbitMaxEccentricity: "eccentricityMax",
      OrbitMinArgOfPeriapsis: "argumentOfPeriapsisMin",
      OrbitMaxArgOfPeriapsis: "argumentOfPeriapsisMax"
    };
    const capacity = finite(plan?.crewCapacity);
    for (const requirement of experiment.requirements ?? []) {
      const name = requirement.name ?? "";
      const value15 = finite(requirement.value);
      const fact = facts[name];
      if (fact && value15 !== void 0) {
        all[fact] = value15;
        continue;
      }
      switch (name) {
        case "Sunlight":
          all.sunlit = true;
          continue;
        case "Shadow":
          all.sunlit = false;
          continue;
        case "CrewMin":
          if (value15 !== void 0 && crew < value15) never = true;
          continue;
        case "CrewMax":
          if (value15 !== void 0 && crew > value15) never = true;
          continue;
        case "CrewCapacityMin":
          if (value15 !== void 0 && capacity !== void 0) {
            if (capacity < value15) never = true;
            continue;
          }
          break;
        case "CrewCapacityMax":
          if (value15 !== void 0 && capacity !== void 0) {
            if (capacity > value15) never = true;
            continue;
          }
          break;
        case "VolumePerCrewMin":
        case "VolumePerCrewMax":
          if (value15 !== void 0) {
            const perCrew = craft.volume / Math.max(crew, 1);
            if (name.endsWith("Min") ? perCrew < value15 : perCrew > value15)
              never = true;
            continue;
          }
          break;
        case "Greenhouse":
          if (!(plan?.devices ?? []).some((d) => d.module === "Greenhouse"))
            never = true;
          continue;
        case "Module":
          if (requirement.text && !(parts ?? []).some((p) => p.modules.includes(requirement.text ?? "")))
            never = true;
          if (requirement.text) continue;
          break;
        case "Part": {
          const ids = (parts ?? []).filter((p) => requirement.text && p.name.startsWith(requirement.text)).map((p) => p.id);
          if (ids.length === 0) never = true;
          alternatives = alternatives.flatMap(
            (alt) => ids.map((id) => ({
              ...alt,
              partsAboard: [...alt.partsAboard ?? [], id]
            }))
          );
          continue;
        }
      }
      unknown.push(name);
    }
    return { all, alternatives, never, unknown };
  }
  transmission();
  if (linked && (!linkedSends || dataUnpredicted)) return null;
  if (resources.length === 0 && processes.length === 0 && switches.length === 0 && gaps.size === 0)
    return null;
  for (const resource of watched) {
    const entries = crew > 0 ? lethal.get(resource) ?? [] : [];
    const followed = (e) => ({
      ...e.after,
      mark: aboutKerbal(e.kerbal, `${CREW_LOST}, ${e.cause}`)
    });
    const perKerbal = entries.some((e) => e.kerbal !== void 0);
    const single = perKerbal ? void 0 : entries[0];
    if (resource === "ElectricCharge") {
      for (const e of entries)
        conditions.push({
          id: e.kerbal ? `out.${resource}.${e.kerbal}` : `out.${resource}`,
          resource,
          atOrBelow: 0,
          effects: [],
          followedBy: followed(e)
        });
      continue;
    }
    const hidden = resource.startsWith("_");
    const supply = !hidden && profile.resources?.[resource]?.isSupply !== false;
    const spender = hidden && (totals.get(resource)?.amount ?? 0) > 0 ? (profile.processes ?? []).find((p) => p.inputs && resource in p.inputs) : void 0;
    const ranOut = supply ? shown(resource) : titled(spender?.title || spender?.name || "") || void 0;
    if (ranOut || single)
      conditions.push({
        id: `out.${resource}`,
        resource,
        atOrBelow: 0,
        effects: [],
        ...ranOut ? { mark: `${ranOut} out` } : {},
        ...single ? { followedBy: followed(single) } : {}
      });
    if (perKerbal)
      for (const e of entries)
        conditions.push({
          id: `out.${resource}.${e.kerbal}`,
          resource,
          atOrBelow: 0,
          effects: [],
          followedBy: followed(e)
        });
  }
  const model = {
    id: KERBALISM_PLAN_MODEL,
    ...antennasBilled ? { settles: [STOCK_TRANSMISSION_GAP] } : {},
    ...antennasBilled || idleOwned ? { replaces: [REALANTENNAS_IDLE_MODEL] } : {},
    resources,
    processes,
    conditions,
    gaps: [...gaps.values()],
    ...switches.length > 0 ? { switches } : {},
    ...gates.length > 0 ? { gates } : {},
    ...stores.length > 0 ? { stores } : {},
    ...environment ? {
      environment,
      /* SolarPanelFixer.cs: a panel makes its rating times the star's flux over the flux at the home body's distance. */
      panelFlux: { referenceDistance: environment.starFluxDistance }
    } : {}
  };
  return model;
}
function environmentOf(env) {
  if (!env) return void 0;
  const survivalTemperature = finite(env.survivalTemperature);
  const starFlux = finite(env.starFlux);
  const starFluxDistance = finite(env.starFluxDistance);
  const backgroundFlux = finite(env.backgroundFlux);
  const stefanBoltzmann = finite(env.stefanBoltzmann);
  if (survivalTemperature === void 0 || starFlux === void 0 || starFluxDistance === void 0 || backgroundFlux === void 0 || stefanBoltzmann === void 0 || !env.homeBody)
    return void 0;
  const bodies = {};
  for (const [name, b] of Object.entries(env.bodies ?? {})) {
    const albedo = finite(b.albedo);
    const atmosphereDepth = finite(b.atmosphereDepth);
    const bodyFlux = finite(b.bodyFlux);
    if (albedo === void 0 || atmosphereDepth === void 0 || bodyFlux === void 0)
      continue;
    const surfaceTemperature = finite(b.surfaceTemperature);
    const heights = (b.airAltitudes ?? []).map(finite);
    const temps = (b.airTemperatures ?? []).map(finite);
    const curve = heights.length > 1 && heights.length === temps.length && [...heights, ...temps].every((v) => v !== void 0);
    bodies[name] = {
      albedo,
      atmosphereDepth,
      bodyFlux,
      ...surfaceTemperature !== void 0 ? { surfaceTemperature } : {},
      ...curve ? {
        airAltitude: heights,
        airTemperature: temps
      } : {}
    };
  }
  return {
    survivalTemperature,
    homeBody: env.homeBody,
    starFlux,
    starFluxDistance,
    backgroundFlux,
    stefanBoltzmann,
    bodies
  };
}

// src/Planning/section.tsx
import {
  usePlanningResources,
  useTelemetry as useTelemetry4,
  value as value6
} from "@ksp-gonogo/sitrep-sdk";
import {
  Band,
  DataTable as DataTable2,
  EmptyState as EmptyState3,
  Stack as Stack6,
  writeQuantity as writeQuantity2
} from "@ksp-gonogo/ui-kit";
import { jsx as jsx7, jsxs as jsxs7 } from "react/jsx-runtime";
var CHARGE = "ElectricCharge";
var STOCK_POWER_OUT = "out-of-power";
function unknownFeedBefore(series, feeders, ut) {
  return series.marks.some(
    (m) => m.ut <= ut && [...feeders].some((resource) => m.condition === `unknown.${resource}`)
  );
}
var unitOf = (resource) => resource === CHARGE ? "EC" : "units";
function emptiesAt(series, resource, pick) {
  const first = series.samples[0];
  let before;
  for (const sample of series.samples) {
    const amount = sample.amounts[resource];
    if (!amount) continue;
    const held = pick(amount);
    if (held <= 0)
      return before === void 0 ? 0 : before.ut - first.ut + before.held / (before.held - held) * (sample.ut - before.ut);
    before = { ut: sample.ut, held };
  }
  return void 0;
}
function heldAt(series, resource, ut) {
  const after = series.samples.findIndex((x) => x.ut >= ut);
  if (after < 0) return void 0;
  const b = series.samples[after];
  const to = b.amounts[resource];
  if (!to || after === 0 || b.ut === ut) return to;
  const a = series.samples[after - 1];
  const from = a.amounts[resource];
  if (!from) return void 0;
  const f = (ut - a.ut) / (b.ut - a.ut);
  const between = (x, y) => x + (y - x) * f;
  return {
    current: between(from.current, to.current),
    max: to.max,
    ...from.low !== void 0 && to.low !== void 0 ? { low: between(from.low, to.low) } : {},
    ...from.high !== void 0 && to.high !== void 0 ? { high: between(from.high, to.high) } : {}
  };
}
function supplyRows(series, supplies) {
  const first = series.samples[0];
  const last = series.samples[series.samples.length - 1];
  if (!first || !last) return [];
  const rows = [];
  for (const [resource, held] of Object.entries(first.amounts)) {
    if (resource.startsWith("_") || held.max <= 0 || (resource === CHARGE ? supplies.size === 0 : !supplies.has(resource)))
      continue;
    const end = series.planEndUt === void 0 ? last.amounts[resource] : heldAt(series, resource, series.planEndUt) ?? last.amounts[resource];
    if (!end || end.current === held.current && held.current > 0) continue;
    const lost = series.marks.filter((m) => m.condition === `unknown.${resource}`).reduce(
      (soonest, m) => soonest === void 0 || m.ut < soonest ? m.ut : soonest,
      void 0
    );
    const push = (row) => rows.push(
      lost === void 0 ? row : knownUntil(
        row,
        lost - first.ut,
        series.planEndUt !== void 0 && lost > series.planEndUt
      )
    );
    if (resource === CHARGE) {
      const power = series.marks.find(
        (m) => m.condition === STOCK_POWER_OUT && !m.consequence
      );
      const earliest = power ? power.ut - first.ut : emptiesAt(
        series,
        resource,
        (a) => Math.min(a.current, a.low ?? a.current)
      );
      const latest2 = power ? (latestOf(power) ?? power.ut) - first.ut : emptiesAt(series, resource, (a) => a.high ?? a.current);
      const spread = end.low !== void 0 && end.high !== void 0 && end.low !== end.high;
      push({
        resource,
        end: end.current,
        capacity: end.max,
        ...spread ? { endBetween: [end.low, end.high] } : {},
        ...earliest !== void 0 ? { runsOutAt: earliest } : {},
        ...earliest !== void 0 && latest2 !== void 0 && latest2 > earliest ? { runsOutLatestAt: latest2 } : {},
        ...earliest !== void 0 && latest2 === void 0 ? { orLater: true } : {},
        projected: false
      });
      continue;
    }
    const mark = series.marks.find(
      (m) => m.condition === `out.${resource}` && !m.consequence
    );
    const parted = end.low !== void 0 && end.high !== void 0 && end.low !== end.high;
    const latest = mark && latestOf(mark);
    push({
      resource,
      end: end.current,
      capacity: end.max,
      ...parted ? { endBetween: [end.low, end.high] } : {},
      ...mark ? { runsOutAt: mark.ut - first.ut } : {},
      ...latest !== void 0 ? { runsOutLatestAt: latest - first.ut } : {},
      projected: mark?.projected === true
    });
  }
  return rows;
}
function knownUntil(row, at, endKnown) {
  const { endBetween, runsOutAt, runsOutLatestAt, orLater, ...rest } = row;
  const known = {
    ...rest,
    unknown: true,
    ...at > 0 ? { unknownAfter: at } : {},
    ...endKnown ? { endKnown, ...endBetween ? { endBetween } : {} } : {},
    projected: false
  };
  if (runsOutAt === void 0 || runsOutAt > at) return known;
  if (orLater || runsOutLatestAt !== void 0 && runsOutLatestAt > at)
    return { ...known, runsOutAt, orLater: true };
  return {
    ...known,
    runsOutAt,
    ...runsOutLatestAt !== void 0 ? { runsOutLatestAt } : {}
  };
}
var span = (seconds2) => writeQuantity2(value6("s", seconds2), { decimals: 0 }).replaceAll(" ", "\xA0");
var sameSecond = (a, b) => Math.trunc(a) === Math.trunc(b);
function moment(at, latest) {
  return latest === void 0 || sameSecond(latest, at) ? span(at) : /* @__PURE__ */ jsx7(Band, { min: value6("s", at), max: value6("s", latest) });
}
function latestOf(m) {
  return !m.possible && m.latestUt !== void 0 && m.latestUt > m.ut ? m.latestUt : void 0;
}
function boundedAbove(series, feeders, m) {
  return !m.possible && unknownFeedBefore(series, feeders, m.ut);
}
function crewLostAt(series, feeders = NO_FEEDERS) {
  const first = series.samples[0];
  const lost = series.marks.filter(
    (m) => m.consequence === true && m.tone === "no-go"
  );
  if (!first || lost.length === 0) return void 0;
  const soonest = lost.reduce((a, b) => b.ut < a.ut ? b : a);
  const latest = latestOf(soonest);
  return {
    resource: CREW_LOST,
    end: 0,
    capacity: 0,
    runsOutAt: soonest.ut - first.ut,
    ...latest !== void 0 ? { runsOutLatestAt: latest - first.ut } : {},
    projected: soonest.projected === true,
    ...boundedAbove(series, feeders, soonest) ? { atLatest: true } : {}
  };
}
var NO_FEEDERS = /* @__PURE__ */ new Set();
function crewMarks(series, feeders = NO_FEEDERS) {
  const first = series.samples[0];
  if (!first) return [];
  return series.marks.filter((m) => m.consequence === true).sort((a, b) => a.ut - b.ut).map((m) => {
    const latest = latestOf(m);
    return {
      label: m.label,
      at: m.ut - first.ut,
      ...latest !== void 0 ? { latestAt: latest - first.ut } : {},
      ...boundedAbove(series, feeders, m) ? { atLatest: true } : {}
    };
  });
}
function feedersOf(reading) {
  const known = reading.state === "observed" || reading.state === "held";
  if (!known) return NO_FEEDERS;
  return /* @__PURE__ */ new Set([
    ...(reading.value.rules ?? []).flatMap((r) => r.input ? [r.input] : []),
    ...(reading.value.processes ?? []).flatMap(
      (p) => Object.keys(p.inputs ?? {})
    )
  ]);
}
function namesOf(reading) {
  const known = reading.state === "observed" || reading.state === "held";
  return new Map(
    known ? Object.entries(reading.value.resources ?? {}).flatMap(
      ([name, def]) => def.displayName ? [[name, def.displayName]] : []
    ) : []
  );
}
function suppliesOf(reading) {
  const known = reading.state === "observed" || reading.state === "held";
  return new Set(
    known ? Object.entries(reading.value.resources ?? {}).flatMap(
      ([name, def]) => def.isSupply === true ? [name] : []
    ) : []
  );
}
function SuppliesSection() {
  const series = usePlanningResources();
  const profile = useTelemetry4("kerbalism.profile");
  const supplyNames = suppliesOf(profile);
  const names = namesOf(profile);
  const feeders = feedersOf(profile);
  const plan = useTelemetry4("kerbalism.editorPlan");
  const inFlight = (plan.state === "observed" || plan.state === "held") && plan.value.scene === "flight";
  const supplies = series ? supplyRows(series, supplyNames) : [];
  const lost = series ? crewLostAt(series, feeders) : void 0;
  const rows = lost ? [...supplies, lost] : supplies;
  const marks = series ? crewMarks(series, feeders) : [];
  if (rows.length === 0 && marks.length === 0)
    return /* @__PURE__ */ jsx7(EmptyState3, { children: "No supplies predicted" });
  return /* @__PURE__ */ jsxs7(Stack6, { children: [
    rows.length > 0 ? /* @__PURE__ */ jsx7(
      DataTable2,
      {
        caption: "Supplies through the predicted flight",
        rowKey: (r) => r.resource,
        rows,
        columns: [
          {
            key: "resource",
            header: "Resource",
            rowHeader: true,
            render: (r) => names.get(r.resource) ?? r.resource
          },
          {
            key: "left",
            header: "Left at end",
            align: "end",
            render: (r) => r.resource === CREW_LOST ? "" : r.unknown && !r.endKnown ? r.unknownAfter === void 0 ? "Not known" : `Not known after ${span(r.unknownAfter)}` : r.endBetween && /* Two ends that print the same figure, such as 0 and 0.00, are one figure. */
            Number(fmtAmt(r.endBetween[0])) !== Number(fmtAmt(r.endBetween[1])) ? `${fmtAmt(r.endBetween[0])} to ${fmtAmt(r.endBetween[1])} of ${fmtAmt(r.capacity)} ${unitOf(r.resource)}` : `${fmtAmt(r.endBetween?.[0] ?? r.end)} of ${fmtAmt(r.capacity)} ${unitOf(r.resource)}`
          },
          {
            key: "runsOut",
            header: "Runs out",
            align: "end",
            render: (r) => r.unknown && r.runsOutAt === void 0 ? "Not known" : r.atLatest && r.runsOutAt !== void 0 ? `${span(r.runsOutLatestAt ?? r.runsOutAt)} at the latest` : r.runsOutAt === void 0 ? "Enough" : r.runsOutLatestAt === void 0 || sameSecond(r.runsOutLatestAt, r.runsOutAt) ? `${span(r.runsOutAt)}${r.orLater ? " or later" : ""}${r.projected ? ", projected" : ""}` : /* @__PURE__ */ jsx7(Band, { min: value6("s", r.runsOutAt), max: value6("s", r.runsOutLatestAt) })
          }
        ]
      }
    ) : null,
    marks.length > 0 ? /* @__PURE__ */ jsx7(
      DataTable2,
      {
        caption: inFlight ? "Crew through the predicted flight" : "Crew through the predicted flight, taken as an average",
        rowKey: (r) => `${r.label}@${r.at}`,
        rows: marks,
        columns: [
          {
            key: "mark",
            header: inFlight ? "Crew" : "Crew (average)",
            rowHeader: true,
            render: (r) => r.label
          },
          {
            key: "at",
            header: "After the flight starts",
            align: "end",
            render: (r) => r.atLatest ? `${span(r.latestAt ?? r.at)} at the latest` : moment(r.at, r.latestAt)
          }
        ]
      }
    ) : null
  ] });
}

// src/Planning/steps.ts
var DEVICE_KIND = {
  id: "kerbalism.device",
  name: "Switch a device",
  group: "Kerbalism",
  inputs: {
    device: { label: "Device", default: "", optionsFromDevices: true },
    state: { label: "State", default: "Off", options: ["On", "Off"] }
  },
  setsDevice: true,
  target: (inputs) => inputs.device === void 0 || inputs.device === "" ? void 0 : `${inputs.device}: ${inputs.state}`
};
KERBALISM.registerContribution({
  id: "kerbalism-plan-steps",
  contributes: "flight-plan.steps",
  requires: "kerbalism",
  compute: () => [DEVICE_KIND]
});

// src/Planning/index.ts
registerPredictionModel({
  id: KERBALISM_PLAN_MODEL,
  requires: "kerbalism",
  owner: KERBALISM,
  deps: [
    "kerbalism.profile",
    "editor.parts",
    "kerbalism.editorPlan",
    "editor.physics",
    "vessel.parts",
    "kerbalism.crew",
    "kerbalism.transmission",
    /* Another Uplink's Topic, which this one's types do not name. */
    SCANSAT_AVAILABLE
  ],
  build: buildSuppliesModel
});
registerAugment3({
  id: "kerbalism.pane.planning.supplies",
  augments: "mode-sections.planning",
  label: "Supplies",
  component: SuppliesSection
});

// src/Planning/figures.ts
var SUPPLIES = ["Food", "Water", "Oxygen"];
var left = (resource) => {
  const current2 = {
    topic: "vessel.resources",
    field: `resources.${resource}.current`
  };
  return {
    id: resource.toLowerCase(),
    label: resource,
    source: current2,
    derive: {
      op: "ratio",
      inputs: [
        current2,
        { topic: "vessel.resources", field: `resources.${resource}.max` }
      ],
      scale: 100
    }
  };
};
var FIGURE = {
  subject: "supplies",
  series: SUPPLIES.map(left),
  unit: "%",
  source: "Kerbalism"
};
KERBALISM.registerContribution({
  id: "kerbalism-plan-figures",
  contributes: "flight-plan.plan-figures",
  requires: "kerbalism",
  compute: () => [{ category: "Resources", ...FIGURE }]
});
KERBALISM.registerContribution({
  id: "kerbalism-step-figures",
  contributes: "flight-plan.step-figures",
  requires: "kerbalism",
  compute: () => [{ step: "*", ...FIGURE }]
});

// src/PowerSystems/PowerFeed.tsx
import { registerAugment as registerAugment4, useProcessor as useProcessor2 } from "@ksp-gonogo/sitrep-sdk";
import { Stack as Stack7, Text as Text6, useWidgetScope } from "@ksp-gonogo/ui-kit";
import { useMemo as useMemo3 } from "react";
import { jsx as jsx8, jsxs as jsxs8 } from "react/jsx-runtime";
var ELECTRIC_CHARGE = "ElectricCharge";
function PowerFeed() {
  const scope = useWidgetScope("power-systems");
  const shipReading = useProcessor2(SHIP_SYSTEMS);
  const ship = shipReading?.state === "observed" || shipReading?.state === "held" ? shipReading.value : void 0;
  const ledger = useMemo3(
    () => ship ? buildLedger({
      resource: ELECTRIC_CHARGE,
      profile: ship.profile,
      lifeSupport: ship.lifeSupport,
      crew: ship.crew
    }) : void 0,
    [ship]
  );
  if (scope?.resource !== ELECTRIC_CHARGE || !ledger) return null;
  if (ledger.terms.length === 0 && ledger.reportedNet === void 0) {
    return null;
  }
  return /* @__PURE__ */ jsx8(LedgerReadingContext.Provider, { value: shipReading, children: /* @__PURE__ */ jsxs8(Stack7, { children: [
    /* @__PURE__ */ jsx8(Text6, { level: "muted", size: "xs", children: "KERBALISM" }),
    /* @__PURE__ */ jsx8(LedgerBody, { ledger })
  ] }) });
}
registerAugment4({
  id: "power-systems-kerbalism",
  augments: "power-systems.sections",
  component: PowerFeed,
  owner: KERBALISM
});

// src/CrewSurvival/index.tsx
import {
  registerAugment as registerAugment5,
  useProcessor as useProcessor3,
  useTelemetry as useTelemetry5,
  value as value11
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge5,
  ModelledAlongside as ModelledAlongside2,
  modelledBeyondReceived as modelledBeyondReceived2,
  writeQuantity as writeQuantity4
} from "@ksp-gonogo/ui-kit";

// src/CrewSurvival/meters.ts
import { value as value10 } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf11, writeQuantity as writeQuantity3 } from "@ksp-gonogo/ui-kit";

// src/CrewSurvival/processor.ts
import { deriveReading as deriveReading2, value as value7 } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf7, magnitudeOr as magnitudeOr4 } from "@ksp-gonogo/ui-kit";
var SOON_DEATH_SEC = 600;
var CRITICAL_FRACTION = 0.8;
function toneFor(fraction) {
  if (fraction >= CRITICAL_FRACTION) return "nogo";
  if (fraction >= 0.5) return "warn";
  return "go";
}
function kerbalTone(worstFraction, marginToActSec) {
  if (marginToActSec !== null && marginToActSec < SOON_DEATH_SEC) return "nogo";
  return toneFor(worstFraction);
}
function onFatalAxis(accumulated, threshold) {
  return accumulated.dividedBy(threshold).in("ratio").max(0).min(1);
}
function ruleFraction(rule) {
  const accumulated = rule.problem;
  const threshold = rule.fatalThreshold;
  if (accumulated == null || threshold == null) return null;
  if (magnitudeOf7(accumulated) === null) return null;
  const limit = magnitudeOr4(threshold, Number.NaN);
  if (!Number.isFinite(limit) || limit <= 0) return null;
  return magnitudeOf7(onFatalAxis(accumulated, threshold));
}
function toKerbalSurvival(name, trait, entry, marginToAct2, carried) {
  const rules = [];
  for (const rule of entry?.rules ?? []) {
    if (!rule.name) continue;
    const fraction = ruleFraction(rule);
    if (fraction === null) continue;
    rules.push(
      carried.has(ruleKey(name, rule.name)) ? { name: rule.name, fraction, carried: true } : { name: rule.name, fraction }
    );
  }
  rules.sort((a, b) => b.fraction - a.fraction);
  const worstRule = rules[0];
  return {
    name,
    trait,
    rules,
    worstRule,
    marginToAct: marginToAct2,
    tone: kerbalTone(worstRule?.fraction ?? 0, magnitudeOf7(marginToAct2.value))
  };
}
function marginSecondsOf(kerbal) {
  return magnitudeOf7(kerbal.marginToAct.value);
}
function marginToAct(kerbals, name, receivedUt, oneWay) {
  const deadlineIn = (entries) => {
    const deadline = entries.find((e) => e.name === name)?.deathClockUt;
    return deadline?.isFinite() === true ? deadline : void 0;
  };
  const marginFrom = (deadline, fromUt) => {
    if (deadline === void 0 || oneWay === null) return void 0;
    return deadline.minus(fromUt).minus(oneWay).max(0);
  };
  return deriveReading2(
    kerbals,
    (entries) => marginFrom(deadlineIn(entries), receivedUt),
    (modelled, atUt) => marginFrom(deadlineIn(modelled), atUt)
  );
}
function oneWayOf(delay) {
  const oneWay = delay?.oneWaySeconds;
  return oneWay?.isFinite() === true ? oneWay : null;
}
function deriveCrewSurvival(crew, kerbals, marginOf, carried = /* @__PURE__ */ new Set()) {
  const byName = /* @__PURE__ */ new Map();
  for (const entry of kerbals ?? []) {
    if (entry.name) byName.set(entry.name, entry);
  }
  const kerbalsOut = (crew?.crew ?? []).map((member) => {
    const name = member.name ?? "Unknown";
    return toKerbalSurvival(
      name,
      member.trait,
      byName.get(name),
      marginOf(name),
      carried
    );
  });
  const clocks = kerbalsOut.map(marginSecondsOf).filter((s) => s !== null);
  return {
    kerbals: kerbalsOut,
    soonestMarginToActSec: clocks.length > 0 ? Math.min(...clocks) : null
  };
}
var CREW_SURVIVAL = KERBALISM.registerProcessor({
  id: "crew-survival",
  deps: ["vessel.crew", { reading: "kerbalism.crew" }, "comms.delay"],
  // Explicitly typed (rather than relying on inference through the sdk
  // facade's intentionally loose `compute: (values: any) => R` leaf
  // signature, see registerProcessor's own doc comment): an `any`-typed
  // receiver does not contextually type a chained `.map()`/`.filter()`
  // callback's own parameters, which trips `noImplicitAny` on every one of
  // them the moment more than plain property access is needed.
  compute: ([crew, kerbals, delay], frame) => {
    const receivedUt = value7("ut", frame.viewUt);
    const oneWay = oneWayOf(delay ?? void 0);
    const marginOf = (name) => marginToAct(kerbals, name, receivedUt, oneWay);
    if (kerbals.state === "held" && kerbals.reckoning.status === "available") {
      const projected = kerbals.reckoning.value;
      return {
        ...deriveCrewSurvival(
          crew ?? void 0,
          projected,
          marginOf,
          carriedRules(projected, kerbals.reckoning.modelled)
        ),
        basis: kerbals.reckoning.basis
      };
    }
    return deriveCrewSurvival(
      crew ?? void 0,
      kerbals.state === "observed" || kerbals.state === "held" ? kerbals.value : void 0,
      marginOf
    );
  }
});
function survivalFrom(reading) {
  if (reading?.state !== "observed" && reading?.state !== "held") {
    return void 0;
  }
  const survival = reading.value;
  if (survival === void 0) return void 0;
  return {
    survival,
    held: reading.state === "held",
    basis: reading.state === "held" ? survival.basis : void 0
  };
}
function ruleKey(kerbal, rule) {
  return `${kerbal}\0${rule}`;
}
function carriedRules(projected, modelled) {
  const carried = /* @__PURE__ */ new Set();
  for (const { path } of modelled) {
    const match = /^(\d+)\.rules\.(\d+)\.problem$/.exec(path);
    if (!match) continue;
    const entry = projected[Number(match[1])];
    const rule = entry?.rules?.[Number(match[2])];
    if (entry?.name && rule?.name) carried.add(ruleKey(entry.name, rule.name));
  }
  return carried;
}
function criticalCause(kerbal) {
  if (kerbal.tone !== "nogo") return null;
  const margin = marginSecondsOf(kerbal);
  if (margin !== null && margin < SOON_DEATH_SEC) return "death-clock";
  return kerbal.worstRule?.carried ? "carried-rule" : "rule";
}

// src/CrewSurvival/steadyMeters.ts
import { magnitudeOf as magnitudeOf8 } from "@ksp-gonogo/ui-kit";
var DISPLAY_STEP = 0.01;
var previousByMeter = /* @__PURE__ */ new Map();
function step(magnitude) {
  const n = magnitudeOf8(magnitude);
  return n === null || n === void 0 || Number.isNaN(n) ? "-" : String(Math.round(n / DISPLAY_STEP));
}
function drawnSignature(value15) {
  if (value15 === null || typeof value15 !== "object") return String(value15);
  const v = value15;
  if (typeof v.state !== "string") return `v:${step(value15)}`;
  const parts = [v.state, step(v.value), String(v.grade ?? "")];
  const reckoning = v.reckoning;
  parts.push(String(reckoning?.status ?? "none"));
  if (reckoning?.status === "available") {
    const band = reckoning.band;
    parts.push(
      String(reckoning.basis),
      String(reckoning.beyondReceived),
      step(reckoning.modelled),
      band ? [step(band.lo), step(band.value), step(band.hi), band.kind].join(",") : "no-band"
    );
  }
  return parts.join("|");
}
function steadyMeters(entries) {
  const seen = /* @__PURE__ */ new Set();
  const steady = entries?.map((entry) => {
    seen.add(entry.id);
    const signature = drawnSignature(entry.value);
    const before = previousByMeter.get(entry.id);
    if (before?.signature === signature) {
      return { ...entry, value: before.value };
    }
    previousByMeter.set(entry.id, { signature, value: entry.value });
    return entry;
  });
  for (const id of previousByMeter.keys()) {
    if (!seen.has(id)) previousByMeter.delete(id);
  }
  return steady ?? null;
}

// src/CrewSurvival/ruleReadings.ts
import { bandIn, value as value9 } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf10 } from "@ksp-gonogo/ui-kit";

// src/crewReckoning.ts
import { value as value8 } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf9 } from "@ksp-gonogo/ui-kit";
var CREW_DEGENERATION_HORIZON_SECONDS = 600;
var CREW_HISTORY = {
  spanUt: 1800,
  maxSamples: 32,
  minSamples: 2
};
function fitSlope(pairs) {
  const n = pairs.length;
  if (n < 2) return null;
  const meanX = pairs.reduce((sum, [x]) => sum + x, 0) / n;
  const meanY = pairs.reduce((sum, [, y]) => sum + y, 0) / n;
  let covariance = 0;
  let varianceX = 0;
  for (const [x, y] of pairs) {
    covariance += (x - meanX) * (y - meanY);
    varianceX += (x - meanX) ** 2;
  }
  if (varianceX === 0) return null;
  const perSecond = covariance / varianceX;
  if (!Number.isFinite(perSecond)) return null;
  if (n < 3) return { perSecond, sigma: void 0, samples: n };
  const intercept = meanY - perSecond * meanX;
  let residualSquares = 0;
  for (const [x, y] of pairs) {
    residualSquares += (y - (intercept + perSecond * x)) ** 2;
  }
  const sigma = Math.sqrt(residualSquares / (n - 2) / varianceX);
  return {
    perSecond,
    sigma: Number.isFinite(sigma) ? sigma : void 0,
    samples: n
  };
}
var clamp = (x, low, high) => x < low ? low : x > high ? high : x;
function pairsFor(history, subject, kerbalName, ruleName) {
  const pairs = [];
  for (const point of history) {
    if (point.meta.source !== subject) continue;
    const entry = point.payload?.find((e) => e.name === kerbalName);
    const asOfUt = magnitudeOf9(entry?.rulesAsOfKerbalismUt);
    const rule = entry?.rules?.find((r) => r.name === ruleName);
    const at = magnitudeOf9(rule?.problem);
    if (asOfUt === null || at === null) continue;
    pairs.push([asOfUt, at]);
  }
  return pairs;
}
function movingAccumulators(observed, history, subject, reckonUt) {
  const moving = [];
  observed.forEach((entry, kerbal) => {
    const asOfUt = magnitudeOf9(entry.rulesAsOfKerbalismUt);
    if (asOfUt === null) return;
    const elapsed = reckonUt - asOfUt;
    if (!Number.isFinite(elapsed) || elapsed <= 0 || elapsed > CREW_DEGENERATION_HORIZON_SECONDS) {
      return;
    }
    entry.rules?.forEach((rule, index) => {
      const from = magnitudeOf9(rule.problem);
      if (from === null || entry.name == null || rule.name == null) return;
      const fit = fitSlope(pairsFor(history, subject, entry.name, rule.name));
      if (fit === null || fit.perSecond === 0) return;
      moving.push({
        kerbal,
        rule: index,
        path: `${kerbal}.rules.${index}.problem`,
        from,
        slope: fit.perSecond,
        slopeSigma: fit.sigma,
        asOfUt,
        // The threshold is where this model stops describing anybody. Absent,
        // there is no ceiling to clamp at and the horizon is the only limit.
        ceiling: magnitudeOf9(rule.fatalThreshold) ?? Number.POSITIVE_INFINITY
      });
    });
  });
  return moving;
}
function reckonCrewAccumulators(point, { reckonUt, history }) {
  const observed = point.payload;
  if (observed == null) {
    return {
      declined: {
        reason: "model-inapplicable",
        note: "no crew roster was observed, so there is nothing to advance"
      }
    };
  }
  const moving = movingAccumulators(
    observed,
    history,
    point.meta.source,
    reckonUt
  );
  if (moving.length === 0) {
    return {
      declined: {
        reason: "model-inapplicable",
        note: "no accumulator aboard was observed to be moving, so every rule here is supplied and its value is the reading itself"
      }
    };
  }
  const modelled = [
    { path: "", basis: "rate-integration" },
    ...moving.map(({ path }) => ({
      path,
      basis: "rate-integration"
    }))
  ];
  return {
    modelled,
    reckon: (at) => {
      const next = observed.map((entry) => ({
        ...entry,
        rules: entry.rules?.map((rule) => ({ ...rule }))
      }));
      for (const carried of moving) {
        const target = next[carried.kerbal].rules?.[carried.rule];
        if (!target) continue;
        target.problem = value8("units", carriedValue(carried, at));
      }
      return next;
    },
    bandAt: (at) => {
      const bands = {};
      for (const carried of moving) {
        const { slopeSigma, asOfUt, ceiling } = carried;
        if (slopeSigma === void 0) continue;
        const centre = carriedValue(carried, at);
        const halfWidth = Math.abs(at - asOfUt) * slopeSigma;
        if (!Number.isFinite(halfWidth)) continue;
        bands[carried.path] = {
          value: value8("units", centre),
          /*
           * Clamped to the same range the value is, because the range is not a
           * display convenience: below zero the accumulator does not exist,
           * and above the fatal threshold the kerbal is dead and no rate here
           * describes anybody. An end outside it would be an interval over
           * states that cannot occur, which is a worse claim than a narrow one.
           */
          lo: value8("units", clamp(centre - halfWidth, 0, ceiling)),
          hi: value8("units", clamp(centre + halfWidth, 0, ceiling)),
          kind: "sigma1"
        };
      }
      return Object.keys(bands).length > 0 ? bands : void 0;
    }
  };
}
function carriedValue({ from, slope, asOfUt, ceiling }, at) {
  return clamp(from + slope * (at - asOfUt), 0, ceiling);
}
KERBALISM.registerReckoner(KERBALISM_CREW_TOPIC, {
  deps: [],
  window: CREW_HISTORY,
  reckon: (point, _resolved, frame) => reckonCrewAccumulators(point, frame)
});

// src/CrewSurvival/ruleReadings.ts
function ruleKey2(kerbalName, ruleName) {
  return `${kerbalName}:${ruleName}`;
}
function ruleReadings(reading) {
  const readings = {};
  const observed = reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
  if (!observed) return readings;
  observed.forEach((entry, kerbal) => {
    entry.rules?.forEach((rule, index) => {
      const fraction = ruleFraction(rule);
      const threshold = rule.fatalThreshold;
      if (fraction === null || threshold == null) return;
      if (entry.name == null || rule.name == null) return;
      const key = ruleKey2(entry.name, rule.name);
      if (Object.hasOwn(readings, key)) return;
      readings[key] = fractionReading(
        reading,
        value9("ratio", fraction),
        kerbal,
        index,
        threshold
      );
    });
  });
  return readings;
}
function fractionReading(reading, observedFraction, kerbal, index, threshold) {
  const reckoning = fractionReckoning(reading, kerbal, index, threshold);
  if (reading.state === "observed") {
    return {
      state: "observed",
      value: observedFraction,
      atUt: reading.atUt,
      reckoning
    };
  }
  if (reading.state === "held") {
    return {
      state: "held",
      value: observedFraction,
      asOfUt: reading.asOfUt,
      grade: reading.grade,
      reckoning
    };
  }
  return { state: reading.state, reckoning: { status: "none" } };
}
function fractionReckoning(reading, kerbal, index, threshold) {
  const problem = reading[kerbal]?.rules[index]?.problem.reckoning;
  if (problem?.status !== "available") return { status: "none" };
  const carried = problem.modelled;
  const band = bandIn(problem.band, "units");
  return {
    status: "available",
    atUt: problem.atUt,
    beyondReceived: problem.beyondReceived,
    modelled: carried == null || magnitudeOf10(carried) === null ? value9("ratio", 0) : onFatalAxis(carried, threshold),
    basis: problem.basis,
    band: band === void 0 ? void 0 : onAxis(band, threshold)
  };
}
function onAxis(band, threshold) {
  return {
    value: onFatalAxis(band.value, threshold),
    lo: onFatalAxis(band.lo, threshold),
    hi: onFatalAxis(band.hi, threshold),
    kind: band.kind
  };
}
var CREW_RULE_READINGS = KERBALISM.registerProcessor({
  id: "crew-rule-readings",
  // A READING, not the payload, and the only dep: the reckoning is the whole
  // subject here, and a contribution cannot ask for one itself.
  deps: [{ reading: KERBALISM_CREW_TOPIC }],
  compute: ([reading]) => ruleReadings(reading)
});

// src/CrewSurvival/meters.ts
var RADIATION_DOSE_RULE_NAMES = /* @__PURE__ */ new Set(["radiation", "dose"]);
function ruleLabel(name) {
  if (RADIATION_DOSE_RULE_NAMES.has(name.toLowerCase())) {
    return "Radiation dose";
  }
  return name.length > 0 ? name.charAt(0).toUpperCase() + name.slice(1) : name;
}
var pct = (v) => writeQuantity3(value10("%", v * 100), { decimals: 0 });
function survivalMeters(survival, readings) {
  if (!survival) return null;
  const entries = [];
  for (const kerbal of survival.kerbals) {
    for (const rule of kerbal.rules) {
      const id = ruleKey2(kerbal.name, rule.name);
      const reading = readings?.[id];
      const observed = magnitudeOf11(reading?.value) ?? rule.fraction;
      entries.push({
        id,
        label: ruleLabel(rule.name),
        /*
         * The whole READING, so the bar says how current the figure is and the
         * kit draws the crew model's interval as marks on the track it is
         * about. The lookup is the primitive's and the treatment is the
         * primitive's; this only has to not throw the reading away.
         *
         * The bare fraction is the fallback rather than the norm: it is what
         * is left when the wire carried a rule the reading cannot be keyed to,
         * and a meter drawn from it is the picture every one of these was
         * before the model existed.
         */
        value: reading ?? value10("ratio", rule.fraction),
        tone: toneFor(observed),
        // A caller's label replaces the kit's `<Unit>`, and with it the mark
        // saying the figure is held, so a reading goes without one.
        ...reading === void 0 ? { valueLabel: pct(rule.fraction) } : {},
        // The roster row this meter belongs beside: CrewStatus draws each
        // kerbal's meters under that kerbal, filtered on this name.
        row: kerbal.name
      });
    }
  }
  return entries.length > 0 ? entries : null;
}
KERBALISM.registerContribution({
  id: "crew-survival-meters",
  contributes: "crew-status.meters",
  deps: [CREW_SURVIVAL, CREW_RULE_READINGS],
  requires: "kerbalism",
  /*
   * Both answer with currency and are unwrapped here. A meter's own currency is
   * its rule's reading, which `Meter` marks itself; `CREW_SURVIVAL` supplies
   * only which kerbals there are and the order they sit in.
   */
  compute: (topics) => {
    const rules = topics[CREW_RULE_READINGS.id];
    return steadyMeters(
      survivalMeters(
        survivalFrom(topics[CREW_SURVIVAL.id])?.survival,
        rules?.state === "observed" || rules?.state === "held" ? rules.value : void 0
      )
    );
  }
});

// src/CrewSurvival/index.tsx
import { Fragment as Fragment3, jsx as jsx9, jsxs as jsxs9 } from "react/jsx-runtime";
function findKerbal(survival, crewName, crewIndex) {
  const byIndex = survival.kerbals[crewIndex];
  return byIndex?.name === crewName ? byIndex : survival.kerbals.find((k) => k.name === crewName);
}
function warningFor(kerbal) {
  if (kerbal.tone !== "nogo") return null;
  const margin = marginSecondsOf(kerbal);
  if (margin !== null) {
    if (margin <= 0) {
      return { label: "too late", severity: "nogo" };
    }
    return {
      label: `~${writeQuantity4(value11("s", margin))} to act`,
      severity: "nogo",
      observed: value11("s", margin),
      modelled: modelledBeyondReceived2(kerbal.marginToAct)
    };
  }
  if (kerbal.worstRule) {
    return {
      label: `${ruleLabel(kerbal.worstRule.name)} critical`,
      severity: "nogo"
    };
  }
  return null;
}
function useEvaStatus() {
  const reading = useTelemetry5(KERBALISM_LIFESUPPORT_TOPIC);
  if (reading.state !== "observed" && reading.state !== "held") {
    return void 0;
  }
  const safe = reading.value.habitat?.evaSafe;
  return safe == null ? void 0 : { safe, held: reading.state === "held" };
}
function CrewSurvivalBadgeAugment({
  crewName,
  crewIndex
}) {
  const answer = survivalFrom(useProcessor3(CREW_SURVIVAL));
  const eva = useEvaStatus();
  const kerbal = answer ? findKerbal(answer.survival, crewName, crewIndex) : void 0;
  const warning = kerbal ? warningFor(kerbal) : null;
  const survival = answer && kerbal && warning ? survivalBadge(answer, kerbal, warning) : null;
  if (!eva && !survival) return null;
  return /* @__PURE__ */ jsxs9(Fragment3, { children: [
    eva ? /* @__PURE__ */ jsx9(Badge5, { tone: eva.safe ? "go" : "warn", size: "sm", children: `${eva.safe ? "EVA safe" : "EVA risky"}${eva.held ? " \xB7 held" : ""}` }) : null,
    survival
  ] });
}
function survivalBadge(answer, kerbal, warning) {
  const modelled = answer.held && marginSecondsOf(kerbal) === null && criticalCause(kerbal) === "carried-rule" ? answer.basis : void 0;
  const label = !answer.held ? warning.label : modelled ? `${warning.label} \xB7 modelled` : `${warning.label} \xB7 held`;
  return /* @__PURE__ */ jsxs9(Badge5, { tone: warning.severity, size: "sm", "data-reckoning-basis": modelled, children: [
    label,
    /* @__PURE__ */ jsx9(
      ModelledAlongside2,
      {
        observed: warning.observed,
        modelled: warning.modelled,
        write: writeMargin
      }
    )
  ] });
}
function writeMargin(margin) {
  return `~${writeQuantity4(margin)}`;
}
registerAugment5({
  id: "crew-status-survival-badge",
  augments: "crew-status.row-badges",
  component: CrewSurvivalBadgeAugment,
  channels: [KERBALISM_LIFESUPPORT_TOPIC],
  requires: "kerbalism",
  owner: KERBALISM
});

// src/CrewSurvival/badge.ts
function survivalBadges(survival, currency = "current") {
  if (!survival) return null;
  const critical = survival.kerbals.filter((k) => k.tone === "nogo").length;
  if (critical === 0) return null;
  if (currency === "current") {
    return [
      {
        id: "crew-survival-status",
        label: critical === 1 ? "Crew critical" : `${critical} crew critical`,
        tone: "nogo"
      }
    ];
  }
  const label = currency === "modelled" ? critical === 1 ? "Crit \xB7 modelled" : `${critical} crit \xB7 modelled` : critical === 1 ? "Critical \xB7 held" : `${critical} critical \xB7 held`;
  return [{ id: "crew-survival-status", label, tone: "nogo" }];
}
function survivalBadgesFor(answer) {
  if (!answer) return null;
  const rests = answer.survival.kerbals.some(
    (k) => criticalCause(k) === "carried-rule"
  );
  return survivalBadges(
    answer.survival,
    !answer.held ? "current" : rests ? "modelled" : "held"
  );
}
KERBALISM.registerContribution({
  id: "crew-survival-badge",
  contributes: "crew-status.badges",
  deps: [CREW_SURVIVAL],
  requires: "kerbalism",
  compute: (topics) => survivalBadgesFor(survivalFrom(topics[CREW_SURVIVAL.id]))
});
function bandBadges(readings, survival, held) {
  if (!readings) return null;
  const criticalNow = new Set(
    (survival?.kerbals ?? []).filter((k) => k.tone === "nogo").map((k) => k.name)
  );
  const atRisk = /* @__PURE__ */ new Set();
  for (const [key, reading] of Object.entries(readings)) {
    const kerbal = key.slice(0, key.lastIndexOf(":"));
    if (criticalNow.has(kerbal)) continue;
    if (reading.reckoning.status !== "available") continue;
    const band = reading.reckoning.band;
    if (band === void 0) continue;
    if (!band.hi.greaterThanOrEqual(CRITICAL_FRACTION)) continue;
    const figure = reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
    if (figure?.greaterThanOrEqual(CRITICAL_FRACTION)) continue;
    atRisk.add(kerbal);
  }
  if (atRisk.size === 0) return null;
  const label = atRisk.size === 1 ? "Crew critical in model range" : `${atRisk.size} crew critical in model range`;
  return [
    {
      id: "crew-survival-band",
      label,
      tone: "warn",
      ...held === void 0 ? {} : { held }
    }
  ];
}
KERBALISM.registerContribution({
  id: "crew-survival-band-badge",
  contributes: "crew-status.badges",
  deps: [CREW_RULE_READINGS, CREW_SURVIVAL],
  requires: "kerbalism",
  compute: (topics) => {
    const rules = topics[CREW_RULE_READINGS.id];
    return bandBadges(
      rules?.state === "observed" || rules?.state === "held" ? rules.value : void 0,
      survivalFrom(topics[CREW_SURVIVAL.id])?.survival,
      rules
    );
  }
});

// src/CrewSurvival/rowTone.ts
function rowTones(survival, held) {
  if (!survival) return null;
  const entries = survival.kerbals.filter((k) => k.tone === "nogo").map((k) => ({
    crewName: k.name,
    tone: "nogo",
    ...held === void 0 ? {} : { held }
  }));
  return entries.length > 0 ? entries : null;
}
KERBALISM.registerContribution({
  id: "crew-survival-row-tone",
  contributes: "crew-status.row-tone",
  deps: [CREW_SURVIVAL],
  requires: "kerbalism",
  compute: (topics) => rowTones(
    survivalFrom(topics[CREW_SURVIVAL.id])?.survival,
    topics[CREW_SURVIVAL.id]
  )
});

// src/SpaceWeather/index.tsx
import {
  CELESTIAL_FACTS,
  registerComponent as registerComponent2,
  useProcessor as useProcessor4,
  useStream,
  useTelemetry as useTelemetry6,
  useViewUt,
  value as value12
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge6,
  Box,
  Card as Card2,
  Cluster as Cluster6,
  Countdown,
  EmptyState as EmptyState4,
  Meter as Meter3,
  MissionDate,
  magnitudeOf as magnitudeOf12,
  NULL_DISPLAY as NULL_DISPLAY4,
  Panel as Panel2,
  ReadoutCaption as ReadoutCaption2,
  Section as Section3,
  SectionTitle,
  Stack as Stack8,
  Text as Text7,
  Unit as Unit4
} from "@ksp-gonogo/ui-kit";
import { css, keyframes, styled } from "styled-components";
import { Fragment as Fragment4, jsx as jsx10, jsxs as jsxs10 } from "react/jsx-runtime";
var ABSENCE_TEXT = {
  /* Two different sentences on purpose: a vessel whose subject confirms it has
     no space-weather record (no Kerbalism, or nothing loaded) is not waiting for
     anything. A held record does not empty the board, so it has no sentence
     here. */
  "confirmed-none": "No space-weather data reported",
  awaiting: "Awaiting space weather"
};
function useSpaceWeather() {
  const weatherReading = useTelemetry6("kerbalism.spaceweather");
  const flightReading = useTelemetry6("vessel.flight");
  const flightValue = flightReading.state === "observed" || flightReading.state === "held" ? flightReading.value : void 0;
  const flight = flightValue && flightReading.reckoning.status === "available" ? { ...flightValue, ...flightReading.reckoning.value } : flightReading.state === "observed" ? flightReading.value : void 0;
  const t = weatherReading.state === "observed" || weatherReading.state === "held" ? weatherReading.value : void 0;
  const held = weatherReading.state === "held";
  if (t === void 0) {
    return {
      readable: false,
      absence: weatherReading.state === "absent" ? "confirmed-none" : "awaiting"
    };
  }
  const stormState = t.stormInProgress ? "inprogress" : t.stormIncoming ? "incoming" : t.stormInProgress == null || t.stormIncoming == null ? "unknown" : "none";
  const radiationRadPerSecond = magnitudeOf12(t.radiationRadPerSecond);
  const radiationRadPerHour = radiationRadPerSecond === null ? null : value12("rad/s", radiationRadPerSecond).in("rad/h").magnitude;
  const innerBelt = held ? false : t.innerBelt ?? false;
  const outerBelt = held ? false : t.outerBelt ?? false;
  const magnetosphere = held ? false : t.magnetosphere ?? false;
  const altitudeM = magnitudeOf12(flight?.altitudeAsl);
  return {
    readable: true,
    held,
    data: {
      radiationRadPerHour,
      /* `none` is a promise and a dated one is worth nothing, so a held record
         reports the state it actually has: unknown. The header verdict reads
         this and already answers unknown for it. */
      stormState: held ? "unknown" : stormState,
      innerBelt,
      outerBelt,
      magnetosphere,
      blackout: t.blackout ?? false,
      shieldingValue: magnitudeOf12(t.shieldingAmount),
      // (stormTimeSec removed: see the FUTURE note above.)
      shieldingCapacity: magnitudeOf12(t.shieldingCapacity),
      // The "you are here" dot: a dated altitude would place the craft in a band
      // it may have left, so the rings draw no dot rather than a held one.
      altitudeKm: held || altitudeM === null ? null : altitudeM / 1e3,
      stars: t.stars ?? [],
      storms: t.storms ?? [],
      stormEjectionSpeedMps: magnitudeOf12(t.stormEjectionSpeed),
      // Deterministic noise seed derived from the weather state itself (stable
      // across renders for snapshots; no Math.random, no clock/provider needed).
      // A seed, not a reading, so an unreported dose contributes nothing here
      // rather than propagating an absence into the chart's PRNG.
      seed: Math.round((radiationRadPerHour ?? 0) * 1e3) + (magnetosphere ? 7 : 0) + (innerBelt ? 13 : 0) + (outerBelt ? 29 : 0) + (stormState === "inprogress" ? 101 : stormState === "incoming" ? 53 : 0)
    }
  };
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function doseFraction(radPerHour) {
  const lo = 5e-3;
  const hi = 12;
  const r = Math.max(lo, Math.min(hi, radPerHour));
  return Math.log(r / lo) / Math.log(hi / lo);
}
function doseTone(radPerHour) {
  if (radPerHour === null) return "info";
  if (radPerHour >= 3) return "nogo";
  if (radPerHour >= 0.5) return "warn";
  if (radPerHour >= 0.05) return "info";
  return "go";
}
var TONE_HEX = {
  go: "var(--color-go-mark)",
  info: "var(--color-info-mark)",
  warn: "var(--color-warn-mark)",
  nogo: "var(--color-nogo-mark)"
};
function statusFor(d, held) {
  if (held) return { label: "Held", tone: "info" };
  if (d.stormState === "inprogress" || d.radiationRadPerHour !== null && d.radiationRadPerHour >= 3)
    return { label: "Storm in progress", tone: "nogo" };
  if (d.stormState === "incoming" || d.innerBelt || d.outerBelt)
    return { label: "Exposed", tone: "warn" };
  if (!d.magnetosphere) return { label: "Unshielded", tone: "info" };
  if (d.radiationRadPerHour === null || d.stormState === "unknown")
    return { label: "Storm watch unread", tone: "info" };
  return { label: "Sheltered", tone: "go" };
}
function deriveStorm(entry, index, nowUt, stormEjectionSpeedMps) {
  const state = magnitudeOf12(entry.stormState);
  const stormTime = magnitudeOf12(entry.stormTime);
  const dist = magnitudeOf12(entry.dist);
  const impactEtaSec = stormTime !== null && nowUt !== null ? stormTime - nowUt : null;
  let departureUt = null;
  let progressPct = null;
  if (stormTime !== null && dist !== null && stormEjectionSpeedMps !== null && stormEjectionSpeedMps > 0) {
    const transitSec = dist / stormEjectionSpeedMps;
    departureUt = stormTime - transitSec;
    if (nowUt !== null) {
      progressPct = transitSec > 0 ? Math.max(
        0,
        Math.min(100, (nowUt - departureUt) / transitSec * 100)
      ) : 100;
    }
  }
  return {
    key: `${entry.star ?? "star"}-${index}`,
    star: entry.star ?? "Unknown star",
    state,
    departureUt,
    progressPct,
    impactEtaSec,
    targetKind: entry.targetKind ?? null,
    targetName: entry.targetName ?? null
  };
}
function stormSeverity(state) {
  if (state === null) return "info";
  return state >= 2 ? "nogo" : "warn";
}
function stormLabel(state) {
  if (state === null) return "Unread";
  return state >= 2 ? "Impact" : "Inbound";
}
var SEVERITY_CARD_TONE = {
  go: "go",
  info: "neutral",
  caution: "caution",
  warn: "warn",
  nogo: "nogo",
  offline: "offline"
};
var SEVERITY_HEX = {
  go: "var(--color-go-mark)",
  info: "var(--color-info-mark)",
  caution: "var(--color-caution-mark)",
  warn: "var(--color-warn-mark)",
  nogo: "var(--color-nogo-mark)",
  offline: "var(--color-text-muted)"
};
var STAR_FILL = "var(--color-tag-yellow-fg)";
var STORM_TARGET_VESSEL = 1;
function seedForStar(name) {
  let s = name.length * 101 + 1;
  for (let i = 0; i < name.length; i++) s = s * 31 + name.charCodeAt(i) | 0;
  return s || 1;
}
function pointAt(r, deg) {
  const rad = deg * Math.PI / 180;
  return { x: 50 + r * Math.sin(rad), y: 50 - r * Math.cos(rad) };
}
function starActivity(allStorms, starName) {
  const mine = allStorms.filter((s) => s.star === starName && s.state !== 0);
  if (mine.length === 0) return { level: 0, severity: "go", storms: [] };
  const read3 = mine.filter((s) => s.state !== null);
  if (read3.length === 0) return { level: 0, severity: "info", storms: mine };
  const severity = read3.some((s) => (s.state ?? 0) >= 2) ? "nogo" : "warn";
  const level = Math.max(
    ...read3.map((s) => {
      if ((s.state ?? 0) >= 2) return 1;
      if (s.departureUt === null || s.progressPct === null) return 0.5;
      return Math.max(0.15, Math.min(1, s.progressPct / 100));
    })
  );
  return { level, severity, storms: mine };
}
function ringGeometry(level) {
  return {
    baseR: 20 + level * 18,
    jitterAmp: 1.2 + level * 7,
    strokeWidth: 1 + level * 1.6,
    opacity: 0.4 + level * 0.5
  };
}
function ringPathD(seed, level) {
  const rng = mulberry32(seed);
  const { baseR, jitterAmp } = ringGeometry(level);
  const ringPoints = 28;
  let d = "";
  for (let i = 0; i <= ringPoints; i++) {
    const deg = 360 * i / ringPoints;
    const jitter = (rng() - 0.5) * jitterAmp;
    const { x, y } = pointAt(baseR + jitter, deg);
    d += `${i === 0 ? "M" : "L"} ${x.toFixed(2)} ${y.toFixed(2)} `;
  }
  return `${d}Z`;
}
function ringColor(level, severity) {
  return level <= 0 ? "var(--color-text-muted)" : SEVERITY_HEX[severity];
}
var cmeRingPulse = keyframes`
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
`;
var RingPath = styled.path`
  ${({ $active }) => $active && css`
      @media (prefers-reduced-motion: no-preference) {
        animation: ${cmeRingPulse} 2.4s ease-in-out infinite;
      }
    `}
`;
function StarDiagram({
  starName,
  activity,
  compact
}) {
  const seed = seedForStar(starName);
  const d = ringPathD(seed, activity.level);
  const { strokeWidth, opacity } = ringGeometry(activity.level);
  const color = ringColor(activity.level, activity.severity);
  const label = activity.level <= 0 ? `Solar activity for ${starName}: baseline` : `Solar activity for ${starName}: ${activity.severity === "nogo" ? "CME impacting" : "CME inbound"}`;
  return /* @__PURE__ */ jsx10(
    Box,
    {
      style: {
        flex: "0 0 auto",
        height: compact ? 56 : 76,
        display: "flex",
        alignItems: "center",
        justifyContent: "center"
      },
      children: /* @__PURE__ */ jsxs10(
        "svg",
        {
          viewBox: "0 0 100 100",
          width: "100%",
          height: "100%",
          role: "img",
          "aria-label": label,
          children: [
            /* @__PURE__ */ jsx10(
              RingPath,
              {
                d,
                fill: "none",
                stroke: color,
                strokeWidth,
                opacity,
                $active: activity.level > 0
              }
            ),
            activity.storms.map((storm, i) => {
              const count = activity.storms.length;
              const centreDeg = 360 * i / count;
              const tip = pointAt(46, centreDeg);
              const left2 = pointAt(24, centreDeg - 3);
              const right = pointAt(24, centreDeg + 3);
              return /* @__PURE__ */ jsx10(
                "polygon",
                {
                  points: `${left2.x},${left2.y} ${tip.x},${tip.y} ${right.x},${right.y}`,
                  fill: SEVERITY_HEX[stormSeverity(storm.state)]
                },
                storm.key
              );
            }),
            /* @__PURE__ */ jsx10("circle", { cx: 50, cy: 50, r: 14, fill: STAR_FILL })
          ]
        }
      )
    }
  );
}
function transitThreatColor(storm) {
  if (storm.state !== null && storm.state >= 2) return "var(--color-nogo-mark)";
  if (storm.progressPct === null) return "var(--color-info-mark)";
  if (storm.progressPct >= 66) return "var(--color-nogo-mark)";
  if (storm.progressPct >= 33) return "var(--color-warn-mark)";
  return "var(--color-info-mark)";
}
function StormCard({
  storm,
  compact,
  fallbackBodyName
}) {
  const severity = stormSeverity(storm.state);
  const target = storm.targetName ?? fallbackBodyName ?? "current body";
  const verb = storm.state === null ? "CME state unread for" : storm.state >= 2 ? "Impacting" : "Inbound to";
  const qualifier = storm.targetKind === STORM_TARGET_VESSEL ? " (current vessel)" : "";
  return /* @__PURE__ */ jsx10(
    Card2,
    {
      tone: SEVERITY_CARD_TONE[severity],
      title: storm.star,
      titleRight: /* @__PURE__ */ jsx10(Badge6, { tone: severity, size: "sm", children: stormLabel(storm.state) }),
      children: /* @__PURE__ */ jsxs10(Stack8, { children: [
        /* @__PURE__ */ jsx10(Text7, { level: "muted", size: "xs", children: `${verb} ${target}${qualifier}` }),
        storm.departureUt !== null ? /* @__PURE__ */ jsxs10(Fragment4, { children: [
          !compact && /* @__PURE__ */ jsxs10(Cluster6, { justify: "between", children: [
            /* @__PURE__ */ jsx10(Text7, { level: "muted", size: "xs", children: "Departed" }),
            /* @__PURE__ */ jsx10(Text7, { size: "xs", children: /* @__PURE__ */ jsx10(MissionDate, { value: storm.departureUt }) })
          ] }),
          storm.progressPct !== null ? /* @__PURE__ */ jsx10(
            Meter3,
            {
              hideLabel: true,
              label: `Transit progress from ${storm.star}`,
              value: value12("ratio", storm.progressPct / 100),
              fillColor: transitThreatColor(storm)
            }
          ) : /* @__PURE__ */ jsx10(Text7, { level: "muted", size: "xs", children: "Transit progress needs a mission clock." })
        ] }) : /* @__PURE__ */ jsx10(Text7, { level: "muted", size: "xs", children: "Transit data not yet captured." }),
        /* @__PURE__ */ jsxs10(Cluster6, { justify: "between", children: [
          /* @__PURE__ */ jsx10(Text7, { level: "muted", size: "xs", children: "Impact" }),
          /* @__PURE__ */ jsx10(
            Text7,
            {
              tone: storm.state !== null && storm.state >= 2 ? "nogo" : "warn",
              size: "xs",
              weight: "semibold",
              children: storm.impactEtaSec !== null ? /* @__PURE__ */ jsx10(Countdown, { value: storm.impactEtaSec, clock: true }) : "unknown"
            }
          )
        ] })
      ] })
    }
  );
}
function StormTimeline({ state }) {
  const phases = [
    { key: "quiet", label: "Quiet", tone: "go", w: 34 },
    { key: "incoming", label: "Incoming", tone: "warn", w: 22 },
    { key: "inprogress", label: "Storm", tone: "nogo", w: 22 },
    { key: "passed", label: "Passed", tone: "go", w: 22 }
  ];
  const nowPct = state === "unknown" ? null : state === "none" ? 17 : state === "incoming" ? 45 : 67;
  const headline = state === "inprogress" ? "Storm in progress" : state === "incoming" ? "CME inbound" : state === "unknown" ? "Storm state unread" : "No storm activity";
  let acc = 0;
  return /* @__PURE__ */ jsxs10(Section3, { style: STAT_SECTION, children: [
    /* @__PURE__ */ jsxs10("div", { style: SECTION_HEAD, children: [
      /* @__PURE__ */ jsx10("span", { style: SECTION_LABEL, children: "Storm forecast" }),
      /* @__PURE__ */ jsx10(
        "span",
        {
          style: sectionValueStyle(
            state === "none" ? "go" : state === "unknown" ? "info" : "warn"
          ),
          children: headline
        }
      )
    ] }),
    /* @__PURE__ */ jsxs10(
      "svg",
      {
        viewBox: "0 0 100 14",
        preserveAspectRatio: "none",
        width: "100%",
        height: "16",
        role: "img",
        "aria-label": headline,
        children: [
          phases.map((p) => {
            const x = acc;
            acc += p.w;
            return /* @__PURE__ */ jsx10(
              "rect",
              {
                x,
                y: 3,
                width: p.w - 0.6,
                height: 8,
                rx: 1,
                fill: TONE_HEX[p.tone],
                opacity: 0.9
              },
              p.key
            );
          }),
          nowPct !== null && /* @__PURE__ */ jsxs10(Fragment4, { children: [
            /* @__PURE__ */ jsx10(
              "line",
              {
                x1: nowPct,
                y1: 0,
                x2: nowPct,
                y2: 14,
                stroke: "var(--color-text-primary)",
                strokeWidth: 0.8
              }
            ),
            /* @__PURE__ */ jsx10(
              "circle",
              {
                cx: nowPct,
                cy: 1.6,
                r: 1.6,
                fill: "var(--color-text-primary)"
              }
            )
          ] })
        ]
      }
    )
  ] });
}
function BeltRings({
  inner,
  outer,
  magnetosphere,
  altitudeKm
}) {
  const cx = 50;
  const cy = 50;
  const rings = [
    {
      r: 48,
      tone: "info",
      label: "Magnetopause",
      active: magnetosphere
    },
    { r: 40, tone: "warn", label: "Outer belt", active: outer },
    { r: 26, tone: "nogo", label: "Inner belt", active: inner }
  ];
  const vr = inner || outer ? inner ? 26 : 40 : altitudeKm === null ? null : 12 + Math.min(1, Math.max(0, altitudeKm / 8e3)) * 36;
  const vesselTone = inner ? "nogo" : outer ? "warn" : magnetosphere ? "go" : "info";
  return /* @__PURE__ */ jsxs10(
    "svg",
    {
      viewBox: "0 0 100 100",
      style: {
        maxHeight: "100%",
        maxWidth: "100%",
        width: "auto",
        height: "100%"
      },
      role: "img",
      "aria-label": vr === null ? "Radiation belts, vessel position unknown" : "Radiation belt position",
      children: [
        rings.map((ring) => /* @__PURE__ */ jsx10(
          "circle",
          {
            cx,
            cy,
            r: ring.r,
            fill: "none",
            stroke: TONE_HEX[ring.tone],
            strokeWidth: ring.active ? 2.4 : 1,
            opacity: ring.active ? 1 : 0.35,
            strokeDasharray: ring.active ? void 0 : "2 2"
          },
          ring.label
        )),
        outer && !inner && /* @__PURE__ */ jsx10("circle", { cx, cy, r: 40, fill: TONE_HEX.warn, opacity: 0.08 }),
        inner && /* @__PURE__ */ jsx10("circle", { cx, cy, r: 26, fill: TONE_HEX.nogo, opacity: 0.1 }),
        /* @__PURE__ */ jsx10(
          "circle",
          {
            cx,
            cy,
            r: 12,
            fill: "var(--color-accent-fg)",
            opacity: 0.85
          }
        ),
        vr !== null && /* @__PURE__ */ jsx10(
          "circle",
          {
            cx: cx + vr,
            cy,
            r: 3,
            fill: TONE_HEX[vesselTone],
            stroke: "var(--color-text-primary)",
            strokeWidth: 0.6
          }
        )
      ]
    }
  );
}
function SolarWindChart({
  radiation,
  storm,
  seed,
  points = 64
}) {
  const rng = mulberry32(seed || 1);
  const amp = (0.12 + doseFraction(radiation) * 0.8) * (storm ? 1.25 : 1);
  const tone = doseTone(radiation);
  const W = 100;
  const H = 30;
  const mid = H * 0.55;
  const step2 = W / (points - 1);
  let d = `M 0 ${mid.toFixed(2)}`;
  for (let i = 0; i < points; i++) {
    const x = i * step2;
    const n = (rng() - 0.5) * 2 + (rng() - 0.5);
    const y = Math.max(1, Math.min(H - 1, mid - n * amp * mid));
    d += ` L ${x.toFixed(2)} ${y.toFixed(2)}`;
  }
  const area = `${d} L ${W} ${H} L 0 ${H} Z`;
  return /* @__PURE__ */ jsxs10(
    "svg",
    {
      viewBox: `0 0 ${W} ${H}`,
      preserveAspectRatio: "none",
      width: "100%",
      height: "100%",
      role: "img",
      "aria-label": "Solar-wind and radiation-field flux",
      children: [
        /* @__PURE__ */ jsx10("path", { d: area, fill: TONE_HEX[tone], opacity: 0.16 }),
        /* @__PURE__ */ jsx10("path", { d, fill: "none", stroke: TONE_HEX[tone], strokeWidth: 0.9 })
      ]
    }
  );
}
function SpaceWeatherComponent({
  w,
  h
}) {
  const read3 = useSpaceWeather();
  const nowUt = magnitudeOf12(useViewUt());
  const factsReading = useProcessor4(CELESTIAL_FACTS);
  const facts = factsReading?.state === "observed" || factsReading?.state === "held" ? factsReading.value : void 0;
  const identityReading = useStream("vessel.identity");
  const parentIndex = identityReading.state === "observed" || identityReading.state === "held" ? identityReading.value.parentBodyIndex : void 0;
  const fallbackBodyName = parentIndex == null ? void 0 : facts?.nameByIndex[parentIndex];
  if (!read3.readable) {
    return /* @__PURE__ */ jsx10(
      Panel2,
      {
        panelTitle: "Space Weather",
        compactTitle: ["SPACE WX", "WX"],
        sections: /* @__PURE__ */ jsx10(Section3, { fill: true, children: /* @__PURE__ */ jsx10(EmptyState4, { layout: "fill", role: "status", "aria-live": "polite", children: ABSENCE_TEXT[read3.absence] }) })
      }
    );
  }
  const d = read3.data;
  const status = statusFor(d, read3.held);
  const positionUnknown = d.altitudeKm === null && !d.innerBelt && !d.outerBelt;
  const cols = w ?? 8;
  const rows = h ?? 8;
  const compact = cols < 7 || rows < 6;
  const doseText = d.radiationRadPerHour === null ? NULL_DISPLAY4 : d.radiationRadPerHour < 1e-3 ? /* @__PURE__ */ jsx10(Unit4, { value: value12("rad/h", d.radiationRadPerHour), decimals: 3 }) : `${d.radiationRadPerHour.toFixed(d.radiationRadPerHour < 1 ? 3 : 2)} rad/h`;
  const shielding = d.shieldingValue !== null && d.shieldingCapacity !== null && d.shieldingCapacity > 0 ? {
    fraction: d.shieldingValue / d.shieldingCapacity,
    label: `${d.shieldingValue.toFixed(1)} / ${d.shieldingCapacity.toFixed(1)}`
  } : null;
  const shieldFrac = shielding?.fraction ?? null;
  const allStorms = d.storms.map(
    (s, i) => deriveStorm(s, i, nowUt, d.stormEjectionSpeedMps)
  );
  const activeStorms = allStorms.filter((s) => s.state !== 0);
  return /* @__PURE__ */ jsx10(
    Panel2,
    {
      panelTitle: "Space Weather",
      compactTitle: ["SPACE WX", "WX"],
      panelAside: /* @__PURE__ */ jsx10(
        Badge6,
        {
          role: "status",
          "aria-live": "polite",
          tone: status.tone === "go" ? "go" : status.tone === "nogo" ? "nogo" : "warn",
          children: status.label
        }
      ),
      sections: [
        read3.held && /* @__PURE__ */ jsx10(Section3, { full: true, children: /* @__PURE__ */ jsx10(Text7, { tone: "warn", size: "xs", role: "status", "aria-live": "polite", children: "Space weather held: the dose, shielding, stars and CMEs are the last reported, and the craft's position in the belts is unknown." }) }, "dated"),
        /* Sun vantage first: the widget's subject is what the STAR is doing,
           and the vessel-local consequence below is downstream of it. */
        /* @__PURE__ */ jsxs10(Section3, { children: [
          /* @__PURE__ */ jsx10(SectionTitle, { children: "Stars" }),
          d.stars.length === 0 ? /* @__PURE__ */ jsx10(EmptyState4, { children: "No stars detected yet." }) : (
            // `justify="start"`, not Cluster's default `between`: with one or two
            // stars, space-between shoves the cards to opposite edges with a
            // canyon between them, which reads as broken rather than as "not much
            // going on". Packing left with a fixed card width is what scales from
            // a lone star to a five-star system, wrapping instead of stretching.
            /* @__PURE__ */ jsx10(Cluster6, { wrap: true, justify: "start", children: d.stars.map((star) => {
              const name = star.star ?? "Unknown star";
              const activity = starActivity(allStorms, name);
              return /* @__PURE__ */ jsx10(
                Card2,
                {
                  tone: SEVERITY_CARD_TONE[activity.severity],
                  style: { width: 128, flexShrink: 0 },
                  top: /* @__PURE__ */ jsx10(
                    StarDiagram,
                    {
                      starName: name,
                      activity,
                      compact
                    }
                  ),
                  title: name,
                  children: /* @__PURE__ */ jsx10(Text7, { level: "muted", size: "xs", children: /* @__PURE__ */ jsx10(Unit4, { value: star.distance }) })
                },
                name
              );
            }) })
          )
        ] }, "stars"),
        /* @__PURE__ */ jsxs10(Section3, { children: [
          /* @__PURE__ */ jsx10(SectionTitle, { children: "CME tracker" }),
          activeStorms.length === 0 ? /* @__PURE__ */ jsx10(EmptyState4, { children: "No inbound CMEs detected." }) : /* @__PURE__ */ jsx10(Stack8, { children: activeStorms.map((storm) => /* @__PURE__ */ jsx10(
            StormCard,
            {
              storm,
              compact,
              fallbackBodyName
            },
            storm.key
          )) })
        ] }, "cme"),
        /* @__PURE__ */ jsx10(Section3, { full: true, children: /* @__PURE__ */ jsx10(StormTimeline, { state: d.stormState }) }, "timeline"),
        /* @__PURE__ */ jsx10(Section3, { full: true, children: /* @__PURE__ */ jsxs10("div", { style: midRowStyle(compact), children: [
          /* @__PURE__ */ jsxs10("div", { style: RINGS_SLOT, children: [
            /* @__PURE__ */ jsx10(
              BeltRings,
              {
                inner: d.innerBelt,
                outer: d.outerBelt,
                magnetosphere: d.magnetosphere,
                altitudeKm: d.altitudeKm
              }
            ),
            positionUnknown && // Says WHY the dot is gone. A diagram missing its "you are here"
            // marker otherwise reads as a widget that failed to draw one.
            /* @__PURE__ */ jsx10("span", { style: POSITION_UNKNOWN_TAG, children: "Position unknown" }),
            d.blackout && /* @__PURE__ */ jsx10("span", { style: BLACKOUT_TAG, children: "Comms blackout" })
          ] }),
          /* @__PURE__ */ jsxs10("div", { style: DOSE_SLOT, children: [
            /* @__PURE__ */ jsx10(
              "div",
              {
                style: doseValueStyle(doseTone(d.radiationRadPerHour), compact),
                children: doseText
              }
            ),
            /* @__PURE__ */ jsx10("div", { style: DOSE_CAPTION, children: "habitat dose rate" })
          ] })
        ] }) }, "environment"),
        !compact ? /* @__PURE__ */ jsx10(Section3, { full: true, children: /* @__PURE__ */ jsxs10("div", { style: FLUX_SECTION, children: [
          /* @__PURE__ */ jsx10(ReadoutCaption2, { style: SPACED_CAPTION, children: "Solar-wind flux" }),
          /* @__PURE__ */ jsx10("div", { style: CHART_SLOT, children: d.radiationRadPerHour === null ? /* @__PURE__ */ jsx10(EmptyState4, { children: "Flux needs a dose rate" }) : /* @__PURE__ */ jsx10(
            SolarWindChart,
            {
              radiation: d.radiationRadPerHour,
              storm: d.stormState === "inprogress",
              seed: d.seed
            }
          ) })
        ] }) }, "flux") : null,
        /* @__PURE__ */ jsx10(Section3, { full: true, children: /* @__PURE__ */ jsxs10("div", { style: FOOTER_ROW, children: [
          /* @__PURE__ */ jsx10(
            Meter3,
            {
              label: "Shielding",
              value: shieldFrac === null ? null : value12("ratio", shieldFrac),
              tone: shieldFrac === null ? "info" : shieldFrac >= 0.6 ? "go" : shieldFrac >= 0.3 ? "warn" : "nogo",
              valueLabel: shielding?.label
            }
          ),
          !compact && /* @__PURE__ */ jsxs10("div", { style: ENV_ROW, children: [
            /* @__PURE__ */ jsx10("span", { style: envTagStyle(d.magnetosphere), children: "Magnetosphere" }),
            /* @__PURE__ */ jsx10("span", { style: envTagStyle(d.outerBelt, "warn"), children: "Outer belt" }),
            /* @__PURE__ */ jsx10("span", { style: envTagStyle(d.innerBelt, "nogo"), children: "Inner belt" })
          ] })
        ] }) }, "shielding")
      ]
    }
  );
}
var STAT_SECTION = {
  marginTop: "var(--gap-related-comfortable)"
};
var SECTION_HEAD = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "baseline",
  gap: "var(--gap-related)"
};
var SECTION_LABEL = {
  fontSize: "var(--font-size-caption)",
  color: "var(--color-text-muted)",
  textTransform: "uppercase",
  letterSpacing: "0.06em"
};
function sectionValueStyle(tone) {
  return {
    fontSize: "var(--font-size-caption)",
    color: TONE_HEX[tone],
    fontVariantNumeric: "tabular-nums",
    textAlign: "right",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis"
  };
}
function midRowStyle(compact) {
  return {
    flex: "0 0 auto",
    height: compact ? "68px" : "86px",
    display: "grid",
    gridTemplateColumns: compact ? "minmax(64px, 36%) 1fr" : "minmax(90px, 42%) 1fr",
    alignItems: "stretch",
    // A belt diagram beside a numeric dose readout: two different kinds of
    // thing sharing a row, which is the section gap rather than the related
    // one. It is the column gap only, the row being single.
    gap: "var(--gap-section)",
    marginTop: compact ? "var(--gap-sub-readout)" : "var(--gap-readout-groups)",
    minHeight: 0,
    overflow: "hidden"
  };
}
var FLUX_SECTION = {
  flex: "0 0 auto",
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-related)",
  marginTop: "var(--gap-readout-groups)",
  minHeight: 0
};
var RINGS_SLOT = {
  position: "relative",
  height: "100%",
  minHeight: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  overflow: "hidden"
};
var BLACKOUT_TAG = {
  position: "absolute",
  bottom: "2px",
  left: "50%",
  transform: "translateX(-50%)",
  fontSize: "var(--font-size-caption)",
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  // Text sitting ON the nogo-bg fill, not beside it: -fg (2.61:1 here) fails
  // the 4.5:1 AA floor. -on-bg is the token for exactly this case.
  color: "var(--color-nogo-on-status)",
  background: "var(--color-nogo-status)",
  borderRadius: "var(--radius-regular)",
  padding: "var(--inset-chip)",
  whiteSpace: "nowrap"
};
var POSITION_UNKNOWN_TAG = {
  position: "absolute",
  top: "2px",
  left: "50%",
  transform: "translateX(-50%)",
  fontSize: "var(--font-size-caption)",
  letterSpacing: "0.06em",
  textTransform: "uppercase",
  color: "var(--color-text-muted)",
  border: "1px solid var(--color-border-subtle)",
  borderRadius: "var(--radius-regular)",
  padding: "var(--inset-chip)",
  whiteSpace: "nowrap"
};
var DOSE_SLOT = {
  display: "flex",
  flexDirection: "column",
  minWidth: 0,
  minHeight: 0
};
var DOSE_FONT_COMPACT = "19px";
var DOSE_FONT_FULL = "23px";
function doseValueStyle(tone, compact) {
  return {
    fontSize: compact ? DOSE_FONT_COMPACT : DOSE_FONT_FULL,
    fontWeight: 700,
    lineHeight: 1.05,
    color: TONE_HEX[tone],
    fontVariantNumeric: "tabular-nums",
    whiteSpace: "nowrap",
    flex: "0 0 auto"
  };
}
var DOSE_CAPTION = {
  fontSize: "var(--font-size-caption)",
  color: "var(--color-text-muted)",
  textTransform: "uppercase",
  letterSpacing: "0.06em"
};
var SPACED_CAPTION = {
  display: "block",
  marginTop: "var(--gap-related-comfortable)"
};
var CHART_SLOT = {
  flex: "0 0 auto",
  height: "44px",
  width: "100%"
};
var FOOTER_ROW = {
  display: "flex",
  flexDirection: "column",
  gap: "var(--gap-related)",
  marginTop: "auto",
  paddingTop: "var(--gap-related-compact)"
};
var ENV_ROW = {
  display: "flex",
  gap: "var(--gap-related)",
  flexWrap: "wrap"
};
function envTagStyle(on, tone) {
  const active = TONE_HEX[tone ?? "go"];
  return {
    fontSize: "var(--font-size-caption)",
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    padding: "var(--inset-chip)",
    borderRadius: "var(--radius-regular)",
    border: `1px solid ${on ? active : "var(--color-border-subtle)"}`,
    color: on ? active : "var(--color-text-muted)",
    opacity: on ? 1 : 0.5,
    whiteSpace: "nowrap"
  };
}
registerComponent2({
  id: "space-weather",
  name: "Space Weather",
  description: "Solar activity, coronal mass ejections and your craft's radiation dose.",
  tags: ["telemetry", "kerbalism"],
  defaultSize: { w: 8, h: 11 },
  minSize: { w: 3, h: 4 },
  component: SpaceWeatherComponent,
  channels: ["kerbalism.spaceweather"],
  optionalChannels: ["vessel.flight"],
  defaultConfig: {},
  actions: [],
  owner: KERBALISM
});

// src/lastValue.ts
function lastValue(reading) {
  return reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
}

// src/SpaceWeather/badge.ts
function spaceWeatherBadges(weather, held) {
  if (!weather) return null;
  const marked = held === void 0 ? {} : { held };
  if (weather.stormInProgress === true) {
    return [
      {
        id: "space-weather-status",
        label: "Storm in progress",
        tone: "nogo",
        ...marked
      }
    ];
  }
  if (weather.stormIncoming === true || weather.innerBelt === true || weather.outerBelt === true) {
    return [
      { id: "space-weather-status", label: "Exposed", tone: "warn", ...marked }
    ];
  }
  return null;
}
KERBALISM.registerContribution({
  id: "space-weather-badge",
  contributes: "space-weather.badges",
  deps: ["kerbalism.spaceweather"],
  requires: "kerbalism",
  compute: (topics) => spaceWeatherBadges(
    lastValue(topics["kerbalism.spaceweather"]),
    topics["kerbalism.spaceweather"]
  )
});

// src/SystemViewCme/contribution.ts
import { magnitudeOf as magnitudeOf13 } from "@ksp-gonogo/ui-kit";
var STORM_STATE_INBOUND = 1;
var STORM_STATE_IN_PROGRESS = 2;
function stormStateLabel(state) {
  if (state === STORM_STATE_INBOUND) return "inbound";
  if (state === STORM_STATE_IN_PROGRESS) return "in progress";
  return "unknown";
}
function bearingMetres(direction, distMetres) {
  if (!direction) return null;
  const dx = magnitudeOf13(direction.x);
  const dy = magnitudeOf13(direction.y);
  const dz = magnitudeOf13(direction.z);
  if (dx == null || dy == null || dz == null) return null;
  const mag = Math.hypot(dx, dy, dz);
  if (!(mag > 0)) return null;
  return {
    xMetres: -dx / mag * distMetres || 0,
    yMetres: -dz / mag * distMetres || 0,
    zMetres: -dy / mag * distMetres || 0
  };
}
function computeCmeEntities(weather, held = false) {
  if (!weather) return [];
  const ejectionSpeedMps = magnitudeOf13(weather.stormEjectionSpeed);
  const entities = [];
  for (const storm of weather.storms ?? []) {
    const entity = computeStormEntity(
      storm,
      weather.stars,
      ejectionSpeedMps,
      held
    );
    if (entity) entities.push(entity);
  }
  return entities;
}
function computeStormEntity(storm, stars, ejectionSpeedMps, held) {
  const state = magnitudeOf13(storm.stormState);
  if (state == null || state === 0) return null;
  if (typeof storm.star !== "string" || storm.star.length === 0) return null;
  const dist = magnitudeOf13(storm.dist);
  if (dist == null || !(dist > 0)) return null;
  const starInfo = stars?.find((s) => s.star === storm.star);
  const bearing = bearingMetres(starInfo?.direction, dist);
  if (!bearing) return null;
  const durationS = magnitudeOf13(storm.stormDuration);
  if (durationS == null || !(durationS > 0)) return null;
  if (ejectionSpeedMps == null || !(ejectionSpeedMps > 0)) return null;
  const segmentLengthMetres = Math.min(durationS * ejectionSpeedMps, dist);
  const arrivalUt = magnitudeOf13(storm.stormTime);
  if (arrivalUt == null || !Number.isFinite(arrivalUt)) return null;
  const meta = {
    star: storm.star,
    state: stormStateLabel(state),
    distM: dist,
    durationS,
    ejectionSpeedMps,
    arrivalUt
  };
  return {
    id: `cme:${storm.star}`,
    // Fixed at the star's own position (the pulse's apex): this entity only
    // projects when the diagram's current frame IS that star (SystemView's
    // "root parent" frame setting, the whole-system view a CME threatening
    // the whole neighbourhood belongs on), same off-frame degrade every
    // other entity gets.
    position: {
      kind: "fixed",
      parentName: storm.star,
      xMetres: 0,
      yMetres: 0,
      zMetres: 0
    },
    shape: {
      kind: "travelling-pulse",
      to: { kind: "fixed", parentName: storm.star, ...bearing },
      segmentLengthMetres,
      arriveUt: arrivalUt,
      // Kerbalism's own `storm_duration` is exactly "how long the storm
      // stays active once it hits" (this contract's own `StormDuration` doc
      // comment): the real UT the trailing edge clears the target.
      clearUt: arrivalUt + durationS
    },
    // Faint while inbound, normal once arrived: an ambient effect that stacks
    // under the CommNet graph and point markers (the travelling pulse's own
    // default layer sits below connection-line and point), never brighter
    // than that tier. The tone never changes with state, only the
    // emphasis, so "arrived" reads as more present without the marker
    // cutting off what is drawn on top or being mistaken for a selection.
    // `warn` is the meaning; which hue it becomes is SystemView's to decide.
    style: {
      emphasis: state === STORM_STATE_IN_PROGRESS ? "normal" : "faint",
      tone: "warn"
    },
    meta,
    ...held ? { currency: "held" } : {}
  };
}
KERBALISM.registerContribution({
  id: "system-view-cme",
  contributes: "tracking-station.entities",
  deps: ["kerbalism.spaceweather"],
  requires: "kerbalism",
  compute: (topics) => computeCmeEntities(
    lastValue(topics["kerbalism.spaceweather"]),
    topics["kerbalism.spaceweather"].state === "held"
  )
});

// src/VesselSchematic/partActions.ts
function computeKerbalismPartActions(instruments) {
  const entries = [];
  for (const instrument of instruments ?? []) {
    const ext = readKerbalismScienceInstrumentExt(instrument);
    if (ext?.kind !== "experiment") continue;
    if (!instrument.partId || !instrument.experimentId) continue;
    if (typeof instrument.running !== "boolean") continue;
    const title = instrument.title || instrument.experimentId;
    const running = instrument.running;
    entries.push({
      partId: instrument.partId,
      name: `${instrument.experimentId}.${running ? "stop" : "start"}`,
      label: `${running ? "Stop" : "Start"} ${title}`,
      group: "Science",
      // A broken experiment cannot be switched.
      active: ext.runningState !== "Broken" && ext.expStatus !== "Broken",
      command: running ? "science.experiment.stop" : "science.experiment.start",
      args: {
        partId: instrument.partId,
        experimentId: instrument.experimentId
      }
    });
  }
  return entries;
}
KERBALISM.registerContribution({
  id: "vessel-schematic-part-actions",
  contributes: "vessel-schematic.part-actions",
  deps: ["science.instruments"],
  requires: "kerbalism",
  compute: (topics) => computeKerbalismPartActions(lastValue(topics["science.instruments"]))
});

// src/VesselSchematic/partMeta.ts
import { magnitudeOf as magnitudeOf14 } from "@ksp-gonogo/ui-kit";
function computeKerbalismPartMeta(lifeSupport, held) {
  if (!lifeSupport) return [];
  const entries = [];
  for (const entry of lifeSupport.processes ?? []) {
    const flightId = magnitudeOf14(entry.flightId);
    if (flightId === null) continue;
    const label = entry.title || entry.resource || "process";
    const running = entry.running === true;
    const broken = entry.broken === true;
    const unread = entry.broken == null || entry.running == null;
    entries.push({
      partId: String(flightId),
      label,
      tone: broken ? "nogo" : running ? "go" : unread ? "warn" : "neutral",
      kind: "text",
      text: broken ? "broken" : running ? "running" : unread ? "unknown" : "idle",
      ...held === void 0 ? {} : { held }
    });
  }
  return entries;
}
KERBALISM.registerContribution({
  id: "vessel-schematic-part-meta",
  contributes: "vessel-schematic.part-meta",
  deps: ["kerbalism.lifesupport"],
  requires: "kerbalism",
  compute: (topics) => computeKerbalismPartMeta(
    lastValue(topics["kerbalism.lifesupport"]),
    topics["kerbalism.lifesupport"]
  )
});

// src/VesselSchematic/partMeters.ts
import {
  value as quantity
} from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf15, magnitudeOr as magnitudeOr5 } from "@ksp-gonogo/ui-kit";
var DEFAULT_LOW_THRESHOLD = 0.15;
var CRITICAL_FRACTION_OF_LOW = 0.33;
function partMeterStatus(amount, capacity, lowThreshold) {
  if (capacity <= 0) return null;
  const low = lowThreshold === void 0 ? DEFAULT_LOW_THRESHOLD : magnitudeOr5(lowThreshold, DEFAULT_LOW_THRESHOLD);
  const ratio = amount / capacity;
  if (ratio < low * CRITICAL_FRACTION_OF_LOW) return "critical";
  if (ratio < low) return "low";
  return null;
}
function computeKerbalismPartMeters(wire, profile) {
  if (!wire || !profile) return [];
  const facts = resourceFacts(profile);
  const entries = [];
  for (const part of wire.parts) {
    for (const [name, flow] of Object.entries(part.resources)) {
      const fact = facts.get(name);
      if (!fact?.isSupply || fact.pooled !== false) continue;
      const capacity = magnitudeOr5(flow.maxAmount, 0);
      if (capacity <= 0) continue;
      const amount = magnitudeOf15(flow.amount);
      if (amount === null) continue;
      entries.push({
        partId: String(part.id),
        resource: name,
        displayName: fact.displayName,
        amount: quantity("units", amount),
        capacity: quantity("units", capacity),
        status: partMeterStatus(
          amount,
          capacity,
          profile.resources?.[name]?.lowThreshold
        )
      });
    }
  }
  return entries;
}
function amountReading(parts, amount) {
  if (parts.state === "observed") {
    return {
      state: "observed",
      value: amount,
      atUt: parts.atUt,
      reckoning: { status: "none" }
    };
  }
  if (parts.state === "held") {
    return {
      state: "held",
      value: amount,
      asOfUt: parts.asOfUt,
      grade: parts.grade,
      reckoning: { status: "none" }
    };
  }
  return { state: parts.state, reckoning: { status: "none" } };
}
function kerbalismPartMeterReadings(parts, profile) {
  if (parts?.state !== "observed" && parts?.state !== "held") return [];
  return computeKerbalismPartMeters(parts.value, profile).map((entry) => ({
    ...entry,
    amount: "state" in entry.amount ? entry.amount : amountReading(parts, entry.amount)
  }));
}
KERBALISM.registerContribution({
  id: "vessel-schematic-part-meters",
  contributes: "vessel-schematic.part-meters",
  deps: ["vessel.parts", "kerbalism.profile"],
  requires: "kerbalism",
  compute: (topics) => kerbalismPartMeterReadings(
    topics["vessel.parts"],
    lastValue(topics["kerbalism.profile"])
  )
});

// src/ResourceOps/processFilters.ts
function computeKerbalismProcessTerms(converters) {
  const titles = /* @__PURE__ */ new Set();
  for (const converter of converters ?? []) {
    const title = readKerbalismIsruConverterExt(converter)?.title?.trim();
    if (title) titles.add(title);
  }
  return [...titles];
}
KERBALISM.registerContribution({
  id: "resource-ops-processes",
  contributes: "resource-ops.filters",
  deps: ["isru.converters"],
  requires: "kerbalism",
  compute: (topics) => computeKerbalismProcessTerms(lastValue(topics["isru.converters"]))
});

// src/ScienceFileManager/index.tsx
import {
  readingOf,
  registerAugment as registerAugment6,
  useCommand as useCommand2,
  useTelemetry as useTelemetry8,
  value as value13
} from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge7,
  Button as Button2,
  Cluster as Cluster7,
  Section as Section4,
  Stack as Stack9,
  ToggleButton,
  Text as Text8,
  Unit as Unit5
} from "@ksp-gonogo/ui-kit";

// src/ScienceFileManager/useTransferRailEntry.ts
import { useTelemetry as useTelemetry7 } from "@ksp-gonogo/sitrep-sdk";
import { useRailEntry } from "@ksp-gonogo/ui-kit";
import { useRef } from "react";

// src/ScienceFileManager/transferTrace.ts
import { railTagsForTelemetry } from "@ksp-gonogo/sitrep-sdk";
var KERBALISM_TRANSFER_TAGS = railTagsForTelemetry("continuous");
var TRANSFER_STEP_SECONDS = 1;
var HISTORY_SAMPLES = 900;
var MAX_BRIDGE_SECONDS = 3;
var EMPTY_TRANSFER_TRACE = {
  samples: [],
  lastUt: null
};
function foldTransferObservation(trace, atUt, rateMBps, transmitting) {
  if (rateMBps === null || transmitting === null) return trace;
  if (trace.lastUt !== null && atUt <= trace.lastUt) return trace;
  const rate = transmitting ? Math.max(rateMBps, 0) : 0;
  const prior = trace.samples[trace.samples.length - 1];
  const bridged = trace.lastUt !== null && prior !== void 0 && atUt - trace.lastUt <= MAX_BRIDGE_SECONDS;
  const held = bridged ? Array.from(
    {
      length: Math.max(
        Math.round(
          (atUt - trace.lastUt) / TRANSFER_STEP_SECONDS
        ) - 1,
        0
      )
    },
    () => prior
  ) : [];
  const base = bridged ? trace.samples : [];
  const samples = [...base, ...held, rate].slice(-HISTORY_SAMPLES);
  return { samples, lastUt: atUt };
}
function transferTraceVisible(trace) {
  return trace.samples.some((a) => a > 0);
}
function transferAmplitudes(trace) {
  const peak = Math.max(0, ...trace.samples);
  return trace.samples.map((r) => peak > 0 ? r / peak : 0);
}

// src/ScienceFileManager/useTransferRailEntry.ts
function useTransferRailEntry(experimentsReading, file, subjectId, label) {
  const delay = useTelemetry7("comms.delay");
  const oneWaySeconds = delay.state === "observed" ? delay.value.oneWaySeconds?.magnitude ?? null : null;
  const trace = useRef(EMPTY_TRANSFER_TRACE);
  const lastFolded = useRef(null);
  if (experimentsReading.state === "observed" && lastFolded.current !== experimentsReading) {
    lastFolded.current = experimentsReading;
    trace.current = file ? foldTransferObservation(
      trace.current,
      experimentsReading.atUt.magnitude,
      file.transmitRateMBps?.magnitude ?? null,
      file.transmitting ?? null
    ) : trace.current;
  }
  const current2 = trace.current;
  const ribbonLabel = `${label} transferring to the ground`;
  useRailEntry(
    transferTraceVisible(current2) ? {
      inFlight: [],
      tags: KERBALISM_TRANSFER_TAGS,
      effectiveDelaySeconds: oneWaySeconds,
      "aria-label": ribbonLabel,
      ribbons: [
        {
          id: `kerbalism.transfer.${subjectId}`,
          label: ribbonLabel,
          oneWaySeconds,
          amplitudes: transferAmplitudes(current2),
          ...oneWaySeconds === null ? {} : { spanSamples: oneWaySeconds / TRANSFER_STEP_SECONDS },
          tags: KERBALISM_TRANSFER_TAGS
        }
      ]
    } : null
  );
}

// src/ScienceFileManager/index.tsx
import { Fragment as Fragment5, jsx as jsx11, jsxs as jsxs11 } from "react/jsx-runtime";
function stillTrue(reading, whenConfirmedNothing) {
  if (reading.state === "observed") return reading.value;
  if (reading.state === "held") return reading.value;
  if (reading.state === "absent") return whenConfirmedNothing;
  return void 0;
}
function findDriveEntries(experiments, subjectId) {
  const out = {};
  if (!experiments) return out;
  for (const entry of experiments) {
    if (entry.subjectId !== subjectId) continue;
    const ext = readKerbalismScienceExperimentExt(entry);
    if (!ext) continue;
    if (ext.kind === "file") out.file = ext;
    else if (ext.kind === "sample") out.sample = ext;
  }
  return out;
}
function drivePartName(experiments, subjectId, kind) {
  return experiments?.find(
    (e) => e.subjectId === subjectId && readKerbalismScienceExperimentExt(e)?.kind === kind && e.partName
  )?.partName ?? void 0;
}
function DriveCapacity({
  ext,
  dated,
  partName
}) {
  const hasStorage = ext.storageCapacityMB != null && ext.storageUsedMB != null;
  const hasSlots = ext.sampleSlotsTotal != null && ext.sampleSlotsUsed != null;
  if (!hasStorage && !hasSlots) return null;
  return /* @__PURE__ */ jsxs11(Text8, { size: "xs", level: "muted", children: [
    partName ? `Stored in ${partName}` : "Stored on drive",
    hasStorage && /* @__PURE__ */ jsxs11(Fragment5, { children: [
      " \xB7 files ",
      /* @__PURE__ */ jsx11(Unit5, { value: dated(ext.storageUsedMB) }),
      " used of",
      " ",
      /* @__PURE__ */ jsx11(Unit5, { value: dated(ext.storageCapacityMB) })
    ] }),
    hasSlots && /* @__PURE__ */ jsxs11(Fragment5, { children: [
      " \xB7 sample slots ",
      /* @__PURE__ */ jsx11(Unit5, { value: dated(ext.sampleSlotsUsed) }),
      " used of",
      " ",
      /* @__PURE__ */ jsx11(Unit5, { value: dated(ext.sampleSlotsTotal) })
    ] })
  ] });
}
var UNREAD_FLAG_TITLE = "Kerbalism did not report this flag, so its current state is unknown";
function flagState(flag) {
  if (flag == null) return { read: false, on: false, next: false };
  return { read: true, on: flag, next: !flag };
}
function ScienceDataAboardRowAugment({
  subjectId
}) {
  const experimentsReading = useTelemetry8("science.experiments");
  const experiments = stillTrue(experimentsReading, void 0);
  const held = experimentsReading.state === "held";
  const dated = (figure) => figure == null ? null : readingOf(experimentsReading, () => figure);
  const labs = stillTrue(useTelemetry8("science.lab"), void 0);
  const sendCmd = useCommand2("kerbalism.file.send");
  const deleteCmd = useCommand2("kerbalism.file.delete");
  const analyzeCmd = useCommand2("kerbalism.sample.analyze");
  const dumpCmd = useCommand2("kerbalism.sample.dump");
  const moveCmd = useCommand2("kerbalism.sample.moveToLab");
  const { file, sample } = findDriveEntries(experiments, subjectId);
  useTransferRailEntry(
    experimentsReading,
    file,
    subjectId,
    experiments?.find((e) => e.subjectId === subjectId)?.title || subjectId
  );
  if (!file && !sample) return null;
  const hasLab = (labs?.length ?? 0) > 0;
  const driveExt = file ?? sample;
  const send = flagState(file?.sendFlagged);
  const analyze = flagState(sample?.analyze);
  return /* @__PURE__ */ jsxs11(
    Section4,
    {
      style: { paddingLeft: "var(--indent-row)" },
      "aria-label": "Kerbalism file manager",
      children: [
        file && /* @__PURE__ */ jsxs11(Stack9, { children: [
          /* @__PURE__ */ jsxs11(Cluster7, { wrap: true, justify: "start", children: [
            file.dataSizeMB != null && /* @__PURE__ */ jsxs11(Text8, { size: "xs", children: [
              "File ",
              /* @__PURE__ */ jsx11(Unit5, { value: dated(file.dataSizeMB) })
            ] }),
            file.dataSizeMB != null && file.sciencePerMB != null && /* @__PURE__ */ jsxs11(Text8, { size: "xs", level: "muted", children: [
              "Worth",
              " ",
              /* @__PURE__ */ jsx11(
                Unit5,
                {
                  value: dated(
                    value13(
                      "science",
                      file.dataSizeMB.magnitude * file.sciencePerMB.magnitude
                    )
                  )
                }
              )
            ] }),
            file.transmitRateMBps?.isPositive() && /* @__PURE__ */ jsxs11(Text8, { size: "xs", level: "muted", children: [
              "Sending at ",
              /* @__PURE__ */ jsx11(Unit5, { value: dated(file.transmitRateMBps) })
            ] }),
            file.transmitting === true && /* @__PURE__ */ jsx11(
              Badge7,
              {
                tone: held ? "info" : "go",
                size: "sm",
                role: "status",
                "aria-live": "polite",
                children: held ? "Transmitting \xB7 held" : "Transmitting"
              }
            ),
            file.transmitting == null && /* @__PURE__ */ jsx11(Badge7, { tone: "warn", size: "sm", children: "Transmit unknown" })
          ] }),
          /* @__PURE__ */ jsxs11(Cluster7, { wrap: true, justify: "start", children: [
            /* @__PURE__ */ jsx11(
              ToggleButton,
              {
                command: sendCmd.toArgs(
                  (flag) => ({ subjectId, flag }),
                  { label: send.on ? "Cancel send" : "Send" }
                ),
                state: file?.sendFlagged,
                name: "Send file",
                size: "sm",
                tone: "go",
                unavailable: send.read ? null : UNREAD_FLAG_TITLE,
                "aria-label": "Send file",
                children: (shown) => shown === true ? "Queued" : shown === false ? "Send" : "Unknown"
              }
            ),
            /* @__PURE__ */ jsx11(
              Button2,
              {
                command: deleteCmd.with({ subjectId }, { label: "Delete file" }),
                variant: "ghost",
                size: "sm",
                confirmLabel: "Confirm",
                confirmTone: "nogo",
                "aria-label": "Delete file",
                confirmAriaLabel: "Confirm delete file",
                children: "Delete"
              }
            )
          ] })
        ] }),
        sample && /* @__PURE__ */ jsxs11(Stack9, { children: [
          /* @__PURE__ */ jsxs11(Cluster7, { wrap: true, justify: "start", children: [
            sample.sampleMass != null && /* @__PURE__ */ jsxs11(Text8, { size: "xs", children: [
              "Sample ",
              /* @__PURE__ */ jsx11(Unit5, { value: dated(sample.sampleMass) })
            ] }),
            sample.dataSizeMB != null && sample.sciencePerMB != null && /* @__PURE__ */ jsxs11(Text8, { size: "xs", level: "muted", children: [
              "Worth",
              " ",
              /* @__PURE__ */ jsx11(
                Unit5,
                {
                  value: dated(
                    value13(
                      "science",
                      sample.dataSizeMB.magnitude * sample.sciencePerMB.magnitude
                    )
                  )
                }
              )
            ] })
          ] }),
          /* @__PURE__ */ jsxs11(Cluster7, { wrap: true, justify: "start", children: [
            /* @__PURE__ */ jsx11(
              ToggleButton,
              {
                command: analyzeCmd.toArgs(
                  (flag) => ({ subjectId, flag }),
                  { label: analyze.on ? "Cancel analyze" : "Analyze" }
                ),
                state: sample?.analyze,
                name: "Analyze sample",
                size: "sm",
                tone: "go",
                unavailable: analyze.read ? null : UNREAD_FLAG_TITLE,
                "aria-label": "Flag sample for analysis",
                children: (shown) => shown === true ? "Analyzing" : shown === false ? "Analyze" : "Unknown"
              }
            ),
            /* @__PURE__ */ jsx11(
              Button2,
              {
                command: moveCmd.with({ subjectId }, { label: "Move to lab" }),
                variant: "ghost",
                size: "sm",
                unavailable: hasLab ? null : "No lab part aboard this vessel",
                "aria-label": "Move sample to lab",
                children: "Move to lab"
              }
            ),
            /* @__PURE__ */ jsx11(
              Button2,
              {
                command: dumpCmd.with({ subjectId }, { label: "Dump sample" }),
                variant: "ghost",
                size: "sm",
                confirmLabel: "Confirm",
                confirmTone: "nogo",
                "aria-label": "Dump sample",
                confirmAriaLabel: "Confirm dump sample",
                children: "Dump"
              }
            )
          ] })
        ] }),
        driveExt && /* @__PURE__ */ jsx11(
          DriveCapacity,
          {
            ext: driveExt,
            dated,
            partName: drivePartName(experiments, subjectId, driveExt.kind)
          }
        )
      ]
    }
  );
}
registerAugment6({
  id: "science-data-aboard-row-file-manager",
  augments: "science-data.aboard-row",
  component: ScienceDataAboardRowAugment,
  requires: "kerbalism",
  owner: KERBALISM
});

// src/ExperimentProgress/index.tsx
import {
  readingOf as readingOf2,
  registerAugment as registerAugment7,
  useTelemetry as useTelemetry9
} from "@ksp-gonogo/sitrep-sdk";
import { Cluster as Cluster8, Text as Text9, Unit as Unit6 } from "@ksp-gonogo/ui-kit";
import { jsx as jsx12, jsxs as jsxs12 } from "react/jsx-runtime";
function earningRate(running, ext) {
  const perSecond = ext.dataRateMBps;
  const perMegabyte = ext.sciencePerMB;
  if (perSecond == null || perMegabyte == null) return null;
  const nominal = perSecond.times(perMegabyte);
  if (running === false) return nominal.times(0).in("science/day");
  if (running !== true || ext.prodFactor == null) return null;
  return nominal.times(ext.prodFactor.magnitude).in("science/day");
}
function ExperimentProgressAugment({
  instrument
}) {
  const reading = useTelemetry9("science.instruments");
  if (reading.state !== "observed" && reading.state !== "held") return null;
  const entry = reading.value.find(
    (i) => i.partId === instrument.partId && i.experimentId === instrument.expId
  );
  const ext = readKerbalismScienceInstrumentExt(entry);
  if (ext?.kind !== "experiment") return null;
  const remaining = instrument.running === true && instrument.producing === true ? ext.secondsToComplete : null;
  const earning = earningRate(instrument.running, ext);
  if (remaining == null && earning == null) return null;
  return /* @__PURE__ */ jsxs12(
    Cluster8,
    {
      wrap: true,
      justify: "start",
      role: "group",
      "aria-label": `${instrument.partTitle} earning rate`,
      children: [
        earning != null && /* @__PURE__ */ jsxs12(Text9, { size: "xs", level: "muted", children: [
          "Earning ",
          /* @__PURE__ */ jsx12(Unit6, { value: readingOf2(reading, () => earning) })
        ] }),
        remaining != null && /* @__PURE__ */ jsxs12(Text9, { size: "xs", level: "muted", children: [
          "To finish ",
          /* @__PURE__ */ jsx12(Unit6, { value: readingOf2(reading, () => remaining) })
        ] })
      ]
    }
  );
}
registerAugment7({
  id: "experiments-instrument-progress",
  augments: "experiments.instrument",
  component: ExperimentProgressAugment,
  requires: "kerbalism",
  owner: KERBALISM
});

// src/Reliability/index.tsx
import { registerAugment as registerAugment8, useTelemetry as useTelemetry10 } from "@ksp-gonogo/sitrep-sdk";
import {
  Badge as Badge8,
  Card as Card3,
  Cluster as Cluster10,
  heldWord,
  magnitudeOf as magnitudeOf18,
  Stack as Stack11,
  Text as Text11,
  worstSeverity
} from "@ksp-gonogo/ui-kit";

// src/Reliability/RepairControl.tsx
import { useCommand as useCommand3 } from "@ksp-gonogo/sitrep-sdk";
import {
  Button as Button3,
  Cluster as Cluster9,
  SelectableRow,
  Stack as Stack10,
  Text as Text10
} from "@ksp-gonogo/ui-kit";
import { useState as useState2 } from "react";

// src/Reliability/repair.ts
import { magnitudeOf as magnitudeOf16 } from "@ksp-gonogo/ui-kit";
function carriedOf(member, itemName) {
  let held = 0;
  for (const item of member.carrying ?? []) {
    if (item.name === itemName) held += magnitudeOf16(item.quantity) ?? 0;
  }
  return held;
}
function actionable(condition) {
  return condition === "failed" || condition === "failed-critical" || condition === "service-due";
}
function verbFor(condition) {
  return condition === "service-due" ? "Service" : "Repair";
}
function mayAct(member, trait, level) {
  if (trait) {
    const accepted = trait.split(",").map((t) => t.trim().toLowerCase());
    if (!accepted.includes((member.trait ?? "").toLowerCase())) return false;
  }
  if (level != null && (magnitudeOf16(member.experienceLevel) ?? 0) < level) {
    return false;
  }
  return true;
}
function repairCostResolver(crew, stores) {
  const aboard = /* @__PURE__ */ new Map();
  for (const store of stores) {
    for (const item of store.items ?? []) {
      const seen = aboard.get(item.name);
      aboard.set(item.name, {
        quantity: (seen?.quantity ?? 0) + (magnitudeOf16(item.quantity) ?? 0),
        title: seen?.title ?? item.title
      });
    }
  }
  const titleOf = (name) => {
    const stored = aboard.get(name)?.title;
    if (stored) return stored;
    for (const member of crew) {
      for (const item of member.carrying ?? []) {
        if (item.name === name && item.title) return item.title;
      }
    }
    return void 0;
  };
  return (cost) => (cost ?? []).map((item) => ({
    name: item.name,
    label: titleOf(item.name) ?? item.name,
    needed: magnitudeOf16(item.quantity) ?? 0,
    reserve: aboard.get(item.name)?.quantity ?? 0
  }));
}

// src/Reliability/RepairControl.tsx
import { jsx as jsx13, jsxs as jsxs13 } from "react/jsx-runtime";
function costWords(cost) {
  return cost.map((line) => `${line.needed} \xD7 ${line.label}`).join(", ");
}
function refusalFor(eligibleCount, requirement, short) {
  if (eligibleCount === 0 && requirement) {
    return `Needs ${requirement}, and nobody aboard qualifies`;
  }
  if (eligibleCount === 0) return "Nobody is aboard to do it";
  if (short) {
    return `Needs ${short.needed} ${short.label}, and ${short.reachable} can be reached`;
  }
  return null;
}
function RepairControl({
  partId,
  condition,
  repairTrait,
  repairLevel,
  crew,
  cost
}) {
  const repair = useCommand3("kerbalism.repair");
  const [open, setOpen] = useState2(false);
  const [chosen, setChosen] = useState2(null);
  const verb = verbFor(condition);
  const price = cost.length > 0 ? `Costs ${costWords(cost)}` : null;
  const rankOn = cost[0]?.name;
  const eligible = crew.filter((c) => mayAct(c, repairTrait, repairLevel));
  const readiest = rankOn ? eligible.slice().sort((a, b) => carriedOf(b, rankOn) - carriedOf(a, rankOn))[0] : eligible[0];
  const pick = eligible.find((c) => c.name === chosen);
  const performer = pick?.name ?? readiest?.name ?? null;
  const acting = eligible.find((c) => c.name === performer);
  const lines = cost.map((line) => {
    const carried = acting ? carriedOf(acting, line.name) : 0;
    return { ...line, carried, reachable: carried + line.reserve };
  });
  const short = lines.find((line) => line.reachable < line.needed);
  const requirement = repairTrait ? `${repairTrait}${repairLevel != null ? ` level ${repairLevel}` : ""}` : null;
  const refusal = refusalFor(eligible.length, requirement, short);
  if (!open) {
    return /* @__PURE__ */ jsxs13(Cluster9, { justify: "start", align: "baseline", children: [
      /* @__PURE__ */ jsx13(Button3, { variant: "ghost", size: "sm", onClick: () => setOpen(true), children: verb }),
      price && /* @__PURE__ */ jsx13(Text10, { level: "muted", children: price })
    ] });
  }
  return /* @__PURE__ */ jsxs13(Stack10, { children: [
    lines.map((line) => /* @__PURE__ */ jsx13("span", { children: `${line.needed} \xD7 ${line.label} \xB7 ${line.carried} carried \xB7 ${line.reserve} aboard` }, line.name)),
    eligible.map((member) => /* @__PURE__ */ jsx13(
      SelectableRow,
      {
        selected: member.name === performer,
        onClick: () => setChosen(member.name ?? null),
        children: rankOn ? `${member.name ?? "Unknown"} \xB7 ${carriedOf(member, rankOn)} carried` : member.name ?? "Unknown"
      },
      member.name ?? "unknown"
    )),
    refusal && /* @__PURE__ */ jsx13("span", { children: refusal }),
    /* @__PURE__ */ jsx13(
      Button3,
      {
        command: repair.with(
          { partId, crewName: performer ?? "" },
          { label: `${verb} with ${performer ?? "nobody"}` }
        ),
        variant: "ghost",
        size: "sm",
        confirmLabel: price ? `Confirm, ${price.toLowerCase()}` : "Confirm",
        unavailable: refusal ?? null,
        children: verb
      }
    )
  ] });
}

// src/Reliability/rows.tsx
import { value as value14 } from "@ksp-gonogo/sitrep-sdk";
import { magnitudeOf as magnitudeOf17, Unit as Unit7 } from "@ksp-gonogo/ui-kit";
import { Fragment as Fragment6, jsx as jsx14, jsxs as jsxs14 } from "react/jsx-runtime";
var seconds = (magnitude) => value14("s", magnitude);
var SERVICE_ATTENTION = 0.9;
function serviceBudget(part) {
  return (part.budgets ?? []).find((budget) => budget.kind === "schedule");
}
function isNoteworthy(part) {
  if (part.condition !== "nominal") return true;
  const consumed = magnitudeOf17(serviceBudget(part)?.consumed);
  return consumed !== null && consumed >= SERVICE_ATTENTION;
}
function serviceClause(budget) {
  const used = magnitudeOf17(budget?.usedSeconds);
  const limit = magnitudeOf17(budget?.limitSeconds);
  if (used === null || limit === null) return void 0;
  const label = budget?.label ?? "service";
  if (used >= limit) {
    return /* @__PURE__ */ jsxs14(Fragment6, { children: [
      label,
      " overdue by ",
      /* @__PURE__ */ jsx14(Unit7, { value: seconds(used - limit) })
    ] });
  }
  return /* @__PURE__ */ jsxs14(Fragment6, { children: [
    label,
    " due in ",
    /* @__PURE__ */ jsx14(Unit7, { value: seconds(limit - used) })
  ] });
}
function joined(detail, rest) {
  if (detail && rest) {
    return /* @__PURE__ */ jsxs14(Fragment6, { children: [
      detail,
      " \xB7 ",
      rest
    ] });
  }
  return rest ?? detail;
}
function rowFor(part) {
  const detail = part.conditionDetail ?? void 0;
  if (part.condition === "failed-critical") {
    return { severity: "nogo", word: "critical failure", clause: detail };
  }
  if (part.condition === "failed") {
    return { severity: "nogo", word: "failed", clause: detail };
  }
  if (part.condition === "service-due") {
    const budget = serviceBudget(part);
    const consumed = magnitudeOf17(budget?.consumed);
    const overdue = consumed !== null && consumed >= 1 ? serviceClause(budget) : void 0;
    return {
      severity: "caution",
      word: "service due",
      clause: joined(detail, overdue)
    };
  }
  if (part.condition === "nominal") {
    return {
      severity: "caution",
      word: "service soon",
      clause: serviceClause(serviceBudget(part))
    };
  }
  return { severity: "offline", word: "unreadable", clause: detail };
}

// src/Reliability/index.tsx
import { jsx as jsx15, jsxs as jsxs15 } from "react/jsx-runtime";
function stillTrue2(reading) {
  return reading.state === "observed" || reading.state === "held" ? reading.value : void 0;
}
function KerbalismReliabilityUpdates({
  vesselId,
  compact
}) {
  const identity = stillTrue2(useTelemetry10("vessel.identity"));
  const summary = stillTrue2(useTelemetry10("kerbalism.reliability"));
  const partsReading = useTelemetry10("kerbalism.reliabilityParts");
  const crew = stillTrue2(useTelemetry10("vessel.crew"))?.crew ?? [];
  const stores = stillTrue2(useTelemetry10("vessel.inventory"))?.stores ?? [];
  if (!identity || identity.vesselId !== vesselId) return null;
  if (summary?.coverage !== "modeled") return null;
  const parts = stillTrue2(partsReading);
  if (parts === void 0) return null;
  const noteworthy = parts.filter(isNoteworthy);
  if (noteworthy.length === 0) return null;
  const held = partsReading.state === "held" ? partsReading.grade : null;
  const costOf = repairCostResolver(crew, stores);
  const rows = noteworthy.map((part) => ({ part, row: rowFor(part) }));
  const severity = worstSeverity(rows.map((entry) => entry.row.severity));
  const atRisk = rows.some(
    (entry) => entry.row.severity === "nogo" || entry.part.condition === "unknown"
  );
  return /* @__PURE__ */ jsxs15(Stack11, { role: "group", "aria-label": "Kerbalism reliability", children: [
    /* @__PURE__ */ jsxs15(Cluster10, { justify: "start", wrap: true, children: [
      /* @__PURE__ */ jsx15(Badge8, { tone: severity, children: `${rows.length} ${atRisk ? "at risk" : "to watch"}` }),
      held && /* @__PURE__ */ jsx15(Badge8, { tone: "caution", children: heldWord(held) })
    ] }),
    !compact && rows.map(({ part, row }, index) => (
      // The key falls back to the index, never the title: many modules share a title.
      /* @__PURE__ */ jsxs15(
        Card3,
        {
          tone: row.severity,
          title: part.title ?? "Unknown part",
          titleRight: /* @__PURE__ */ jsx15(Badge8, { tone: row.severity, children: row.word }),
          children: [
            row.clause !== void 0 && /* @__PURE__ */ jsx15(Text11, { level: "muted", children: row.clause }),
            !held && actionable(part.condition) && part.partId && /* @__PURE__ */ jsx15(
              RepairControl,
              {
                partId: part.partId,
                condition: part.condition,
                repairTrait: part.repairTrait,
                repairLevel: magnitudeOf18(part.repairLevel),
                crew,
                cost: costOf(part.repairCost)
              }
            )
          ]
        },
        part.partId ?? `idx-${index}`
      )
    ))
  ] });
}
registerAugment8({
  id: "kerbalism-reliability-updates",
  augments: "vessel-catalog.updates",
  component: KerbalismReliabilityUpdates,
  requires: "kerbalism",
  owner: KERBALISM
});

// src/predictionGaps.ts
import {
  registerPredictionModel as registerPredictionModel2
} from "@ksp-gonogo/sitrep-sdk";
var kerbalismFailures = {
  id: "kerbalism.failures",
  requires: "kerbalism",
  owner: KERBALISM,
  deps: ["kerbalism.reliability"],
  build: ({ "kerbalism.reliability": reliability }) => reliability ? {
    id: "kerbalism.failures",
    gaps: [
      {
        id: "random-failures",
        label: "Random failures are not modelled"
      }
    ]
  } : { id: "kerbalism.failures" }
};
registerPredictionModel2(kerbalismFailures);

// src/Transmission/scienceTransmitted.ts
function scienceTransmittedReadouts(transmission, held) {
  const total = transmission?.scienceTransmitted;
  if (total == null) return null;
  return [
    {
      id: "science-transmitted",
      label: "Transmitted",
      value: total,
      ...held === void 0 ? {} : { held }
    }
  ];
}
KERBALISM.registerContribution({
  id: "science-transmitted",
  contributes: "science-data.archive-readouts",
  requires: "kerbalism",
  deps: [KERBALISM_TRANSMISSION_TOPIC],
  compute: (topics) => scienceTransmittedReadouts(
    lastValue(topics[KERBALISM_TRANSMISSION_TOPIC]),
    topics[KERBALISM_TRANSMISSION_TOPIC]
  )
});

// src/Transmission/linkRate.ts
function kerbalismLinkRate(transmission, held) {
  const rate = transmission?.dataRate?.magnitude;
  if (rate === void 0 || !Number.isFinite(rate)) return null;
  const target = transmission?.target;
  return [
    {
      bitsPerSec: rate,
      ...target ? { target } : {},
      ...held === void 0 ? {} : { held }
    }
  ];
}
KERBALISM.registerContribution({
  id: "comm-signal-link-rate",
  contributes: "comm-signal.link-rate",
  requires: "kerbalism",
  deps: [KERBALISM_TRANSMISSION_TOPIC],
  compute: (topics) => kerbalismLinkRate(
    lastValue(topics[KERBALISM_TRANSMISSION_TOPIC]),
    topics[KERBALISM_TRANSMISSION_TOPIC]
  )
});
export {
  CREW_DEGENERATION_HORIZON_SECONDS,
  CREW_HISTORY,
  CREW_SURVIVAL,
  ISRU_CONVERTERS_TOPIC,
  ISRU_DRILLS_TOPIC,
  KERBALISM_AVAILABLE_TOPIC,
  KERBALISM_CREW_TOPIC,
  KERBALISM_DIAGNOSTICS_TOPIC,
  KERBALISM_FEATURES_TOPIC,
  KERBALISM_ISRU_PROVIDER_ID,
  KERBALISM_LIFESUPPORT_TOPIC,
  KERBALISM_PROFILE_TOPIC,
  KERBALISM_RELIABILITY_PARTS_TOPIC,
  KERBALISM_RELIABILITY_TOPIC,
  KERBALISM_SCIENCE_PROVIDER_ID,
  KERBALISM_SCIENCE_VALUE_MODEL,
  KERBALISM_SPACEWEATHER_TOPIC,
  KERBALISM_TRANSMISSION_TOPIC,
  KERBALISM_UNIT_SYMBOLS,
  RESOURCE_RATE_HORIZON_SECONDS,
  SCIENCE_EXPERIMENTS_TOPIC,
  SCIENCE_EXPERIMENT_BREAKDOWN_TOPIC,
  SCIENCE_INSTRUMENTS_TOPIC,
  SCIENCE_LAB_TOPIC,
  SHIP_SYSTEMS,
  GENERATED_COMMAND_IDS as UPLINK_COMMAND_IDS,
  buildGraph,
  buildLedger,
  closedLoops,
  diagnose,
  fitSlope,
  readKerbalismIsruConverterExt,
  readKerbalismIsruDrillExt,
  readKerbalismScienceBreakdownExt,
  readKerbalismScienceExperimentExt,
  readKerbalismScienceInstrumentExt,
  readKerbalismScienceLabExt,
  reckonCrewAccumulators,
  reckonResourceLevels,
  resourceBoundaryCrossings,
  resourceFacts,
  stronglyConnected,
  summarise,
  wearRows
};
