/**
 * @file vitest/module.test.ts
 * @description This file contains the tests for the TestPlatform.
 * @author Luca Liguori
 */

/* oxlint-disable vitest/no-conditional-expect */

const NAME = 'VitestMatter';
const MATTER_PORT = 8000;

import type { MatterbridgeEndpoint, PlatformMatterbridge } from 'matterbridge';
import { LogLevel } from 'matterbridge/logger';
import { CommonNumberTag } from 'matterbridge/matter';
import {
  ColorControl,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  Groups,
  Identify,
  LevelControl,
  ModeSelect,
  OnOff,
  PowerSource,
  ScenesManagement,
} from 'matterbridge/matter/clusters';
import { flushAsync } from 'matterbridge/test-utils';
import {
  addMatterbridge,
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  getMatterbridge,
  log,
  loggerErrorSpy,
  loggerFatalSpy,
  loggerInfoSpy,
  loggerLogSpy,
  loggerWarnSpy,
  setDebug,
  setupTest,
  startServerNode,
  stopServerNode,
} from 'matterbridge/test-utils/vitest';

import initializePlugin, { TestPlatform, type TestPlatformConfig } from '../src/module.js';

// Warning: the tests in this unit are supposed to run sequentially.

// Setup the test environment
await setupTest(NAME);

describe('TestPlatform', () => {
  let matterbridge: PlatformMatterbridge;
  let testPlatform: TestPlatform;

  const config: TestPlatformConfig = {
    name: 'matterbridge-test',
    type: 'DynamicPlatform',
    version: '1.0.0',
    delayStart: false,
    longDelayStart: false,
    noDevices: false,
    throwLoad: false,
    throwStart: false,
    throwConfigure: false,
    throwShutdown: false,
    loadSwitches: 1,
    loadOutlets: 1,
    loadLights: 1,
    whiteList: [],
    blackList: [],
    setUpdateInterval: 30,
    enableServerDevices: true,
    enableElectrical: true,
    enablePowerSource: true,
    enableModeSelect: true,
    enableReachable: true,
    debug: true,
    unregisterOnShutdown: true,
  };

  beforeAll(async () => {
    // Create Matterbridge environment
    await createTestEnvironment();
    await createServerNode(MATTER_PORT);
    await startServerNode();
    matterbridge = getMatterbridge();
  });

  beforeEach(() => {
    // Reset the mock calls before each test
    vi.clearAllMocks();
  });

  afterEach(async () => {
    // No errors logged during tests
    expect(loggerWarnSpy).not.toHaveBeenCalled();
    expect(loggerErrorSpy).not.toHaveBeenCalled();
    expect(loggerFatalSpy).not.toHaveBeenCalled();
    // Clear debug
    await setDebug(false);
  });

  afterAll(async () => {
    // Destroy Matterbridge environment
    await stopServerNode();
    await destroyTestEnvironment();
    // Restore all mocks
    vi.restoreAllMocks();
  });

  it('should throw error in load when throwLoad is true', () => {
    expect(() => new TestPlatform(matterbridge, log, { ...config, throwLoad: true })).toThrow('Throwing error in load');
  });

  it('should throw error in start when throwStart is true', async () => {
    testPlatform = new TestPlatform(matterbridge, log, { ...config, throwStart: true });
    await expect(testPlatform.onStart()).rejects.toThrow('Throwing error in start');
  });

  it('should throw error in configure when throwConfigure is true', async () => {
    testPlatform = new TestPlatform(matterbridge, log, { ...config, throwConfigure: true });
    await expect(testPlatform.onConfigure()).rejects.toThrow('Throwing error in configure');
  });

  it('should throw error in shutdown when throwShutdown is true', async () => {
    testPlatform = new TestPlatform(matterbridge, log, { ...config, throwShutdown: true });
    await expect(testPlatform.onShutdown()).rejects.toThrow('Throwing error in shutdown');
  });

  it('should throw error in load when version is not valid', () => {
    expect(() => new TestPlatform({ ...matterbridge, matterbridgeVersion: '1.5.0' }, log, config)).toThrow(
      'The test plugin requires Matterbridge version >= "3.11.0". Please update Matterbridge to the latest version in the frontend.',
    );
  });

  it('should apply missing configuration defaults and preserve explicit values', () => {
    const defaults = {
      noDevices: false,
      delayStart: false,
      longDelayStart: false,
      loadSwitches: 1,
      loadOutlets: 1,
      loadLights: 1,
      whiteList: [],
      blackList: [],
      setUpdateInterval: 60,
      enableServerDevices: false,
      enableElectrical: true,
      enablePowerSource: true,
      enableModeSelect: true,
      enableReachable: true,
      throwLoad: false,
      throwStart: false,
      throwConfigure: false,
      throwShutdown: false,
      debug: false,
      unregisterOnShutdown: false,
    };
    const missingConfig = { ...config };
    for (const key of Object.keys(defaults)) Reflect.deleteProperty(missingConfig, key);
    const platform = new TestPlatform(matterbridge, log, missingConfig);
    expect(platform.config).toMatchObject(defaults);

    const explicitConfig = { ...config, enableElectrical: false, loadSwitches: 0, setUpdateInterval: 12, whiteList: ['Switch 0'] };
    const expectedConfig = structuredClone(explicitConfig);
    const explicitPlatform = new TestPlatform(matterbridge, log, explicitConfig);
    expect(explicitPlatform.config).toEqual(expectedConfig);
  });

  it.each([false, undefined])('should skip server devices when enableServerDevices is %s', async (enableServerDevices) => {
    const platform = new TestPlatform(matterbridge, log, { ...config, enableServerDevices, loadSwitches: 0, loadOutlets: 0, loadLights: 0 });
    addMatterbridge(platform);
    const registerDeviceSpy = vi.spyOn(platform, 'registerDevice');
    await platform.onStart();
    expect(platform.config.enableServerDevices).toBe(false);
    expect(registerDeviceSpy).not.toHaveBeenCalled();
    expect(platform.getDevices()).toHaveLength(0);
    await platform.onShutdown();
  });

  it('should skip server devices when regular device loops run', async () => {
    const platform = new TestPlatform(matterbridge, log, { ...config, enableServerDevices: false, noDevices: true });
    addMatterbridge(platform);
    const registerDeviceSpy = vi.spyOn(platform, 'registerDevice');
    await platform.onStart();
    expect(registerDeviceSpy).not.toHaveBeenCalled();
    await platform.onShutdown();
  });

  it('should register server devices and update power when switched', async () => {
    const platform = new TestPlatform(matterbridge, log, { ...config, enableServerDevices: true, loadSwitches: 0, loadOutlets: 0, loadLights: 0 });
    addMatterbridge(platform);
    const registerDeviceSpy = vi.spyOn(platform, 'registerDevice');
    await platform.onStart();
    expect(registerDeviceSpy).toHaveBeenCalledTimes(4);
    platform.config.enableServerDevices = false;
    platform.config.loadSwitches = 0;
    platform.config.loadOutlets = 0;
    platform.config.loadLights = 0;
    await platform.onStart();
    expect(registerDeviceSpy).toHaveBeenCalledTimes(4);

    for (const [device] of registerDeviceSpy.mock.calls) {
      for (const endpoint of [device, ...device.getChildEndpoints()]) {
        if (!endpoint.hasClusterServer(OnOff)) continue;
        await endpoint.setAttribute(OnOff, 'onOff', false);
        await endpoint.setAttribute(OnOff, 'onOff', true);
      }
    }
    await flushAsync();
    expect(loggerInfoSpy).toHaveBeenCalledWith('LightServerFlat onOff attribute changed to true');
    expect(loggerInfoSpy).toHaveBeenCalledWith('OutletServerFlat onOff attribute changed to true');
    expect(loggerInfoSpy).toHaveBeenCalledWith('OutletServerComposed onOff attribute changed to true');
    expect(loggerInfoSpy).toHaveBeenCalledWith('PowerStripServer onOff4 onOff attribute changed to true');
    await platform.onShutdown();
    for (const [device] of registerDeviceSpy.mock.calls) await device.delete();
  });

  it.each([{ blackList: [] }, { blackList: ['Switch 0', 'Outlet 0', 'Light 0'] }])('should skip registration with blacklist $blackList', async ({ blackList }) => {
    const platform = new TestPlatform(matterbridge, log, {
      ...config,
      noDevices: true,
      enableServerDevices: true,
      enableElectrical: false,
      enablePowerSource: false,
      enableModeSelect: false,
      enableReachable: false,
      setUpdateInterval: 0,
      blackList,
    });
    addMatterbridge(platform);
    const registerDeviceSpy = vi.spyOn(platform, 'registerDevice');
    await platform.onStart();
    await platform.onConfigure();
    await platform.intervalHandler();
    expect(registerDeviceSpy).not.toHaveBeenCalled();
    expect(platform.getDevices()).toHaveLength(0);
    await platform.onShutdown();
  });

  it('should run the platform', async () => {
    testPlatform = initializePlugin(matterbridge, log, { ...config, unregisterOnShutdown: true });
    expect(testPlatform).toBeInstanceOf(TestPlatform);
    addMatterbridge(testPlatform);
    const registerDeviceSpy = vi.spyOn(testPlatform, 'registerDevice');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Initializing platform ${config.name}...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Platform ${config.name} initialized successfully`);

    await testPlatform.onStart('Starting test');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${config.name} with reason: Starting test...`);

    const powerStripServer = registerDeviceSpy.mock.calls.map(([device]) => device).find((device) => device.id === 'PowerStripServer');
    expect(powerStripServer).toBeDefined();
    expect(powerStripServer?.mode).toBe('server');
    expect(powerStripServer?.number).toBe(1300);
    expect(powerStripServer?.hasClusterServer(PowerSource)).toBe(true);
    expect(powerStripServer?.hasClusterServer(OnOff)).toBe(false);
    expect(powerStripServer?.hasClusterServer(ElectricalPowerMeasurement)).toBe(false);
    expect(powerStripServer?.parts.size).toBe(4);
    const outletTags = [CommonNumberTag.One, CommonNumberTag.Two, CommonNumberTag.Three, CommonNumberTag.Four];
    for (let index = 1; index <= 4; index++) {
      const outlet = powerStripServer?.parts.get(`onOff${index}`) as MatterbridgeEndpoint | undefined;
      expect(outlet).toBeDefined();
      expect(outlet?.number).toBe(1300 + index);
      expect(outlet?.hasClusterServer(OnOff)).toBe(true);
      expect(outlet?.hasClusterServer(ElectricalPowerMeasurement)).toBe(true);
      expect(outlet?.hasClusterServer(ElectricalEnergyMeasurement)).toBe(true);
      expect(outlet?.hasClusterServer(PowerSource)).toBe(false);
      expect(outlet?.tagList).toEqual([{ namespaceId: outletTags[index - 1].namespaceId, tag: outletTags[index - 1].tag, mfgCode: null }]);
    }

    // Invoke command handlers
    for (const device of testPlatform.getDevices()) {
      if (device.hasClusterServer(Identify)) {
        await device.commandHandler.executeHandler('identify', { request: { identifyTime: 1 } } as any);
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received identify command'));
      }

      if (device.hasClusterServer(OnOff)) {
        await device.commandHandler.executeHandler('on', {} as any);
        await device.commandHandler.executeHandler('off', {} as any);
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received on command'));
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received off command'));
      }

      if ((device.parts.get(device.id + '_modeSelect') as unknown as MatterbridgeEndpoint | undefined)?.hasClusterServer(ModeSelect)) {
        await (device.parts.get(device.id + '_modeSelect') as unknown as MatterbridgeEndpoint | undefined)?.commandHandler.executeHandler('changeToMode', {
          request: { newMode: 1 },
        } as any);
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received changeToMode command'));
      }

      if (device.hasClusterServer(LevelControl)) {
        await device.commandHandler.executeHandler('moveToLevel', { request: { level: 1 } } as any);
        await device.commandHandler.executeHandler('moveToLevelWithOnOff', { request: { level: 1 } } as any);
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received moveToLevel command'));
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received moveToLevelWithOnOff command'));
      }

      if (device.hasClusterServer(ColorControl)) {
        await device.commandHandler.executeHandler('moveToColor', { request: { colorX: 100, colorY: 100 } } as any);
        await device.commandHandler.executeHandler('moveToHueAndSaturation', { request: { hue: 100, saturation: 100 } } as any);
        await device.commandHandler.executeHandler('moveToHue', { request: { hue: 100 } } as any);
        await device.commandHandler.executeHandler('moveToSaturation', { request: { saturation: 100 } } as any);
        await device.commandHandler.executeHandler('moveToColorTemperature', { request: { colorTemperatureMireds: 470 } } as any);
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received moveToColor command'));
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received moveToHueAndSaturation command'));
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received moveToHue command'));
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received moveToSaturation command'));
        expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received moveToColorTemperature command'));
      }
    }

    await testPlatform.onChangeLoggerLevel(LogLevel.DEBUG);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Logger level set to: debug'));

    await testPlatform.onConfigChanged(config);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('has been updated'));

    await testPlatform.onAction('Test action', 'value', 'schema');
    await testPlatform.onAction('Test action');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Received action'));
    await testPlatform.onAction('turnOn');
    await testPlatform.onAction('turnOff');
    await testPlatform.onAction('turnOnDevice', 'Switch 0');
    await testPlatform.onAction('turnOffDevice', 'Switch 0');
    await testPlatform.onAction('turnOnDevice', 'Switch'); // This should not match any device
    await testPlatform.onAction('turnOffDevice', 'Switch'); // This should not match any device
    loggerErrorSpy.mockClear(); // Clear any errors from unmatched devices

    // Fetch tests
    expect(await testPlatform.onFetch('GET')).toBeUndefined();
    const info = await testPlatform.onFetch('GET', 'info');
    expect(info).toEqual({ plugin: testPlatform.name, type: testPlatform.type, version: testPlatform.version, deviceCount: testPlatform.getDevices().length, query: null });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('received onFetch'));

    const infoWithQuery = await testPlatform.onFetch('GET', 'info', { verbose: 'true', limit: '5' });
    expect(infoWithQuery).toEqual({
      plugin: testPlatform.name,
      type: testPlatform.type,
      version: testPlatform.version,
      deviceCount: testPlatform.getDevices().length,
      query: { verbose: 'true', limit: '5' },
    });

    const devices = await testPlatform.onFetch('GET', 'devices');
    expect(devices).toEqual(testPlatform.getDevices().map((device) => ({ name: device.deviceName, serialNumber: device.serialNumber })));

    const post = await testPlatform.onFetch('POST', 'resource', {}, { action: 'create' });
    expect(post).toEqual({ status: 'created', plugin: testPlatform.name });

    const put = await testPlatform.onFetch('PUT', 'resource', {}, { action: 'replace' });
    expect(put).toEqual({ status: 'updated', plugin: testPlatform.name });

    const patch = await testPlatform.onFetch('PATCH', 'resource', {}, { action: 'update' });
    expect(patch).toEqual({ status: 'patched', plugin: testPlatform.name });

    const del = await testPlatform.onFetch('DELETE', 'resource');
    expect(del).toEqual({});

    const unknownPath = await testPlatform.onFetch('GET', 'invalid');
    expect(unknownPath).toBeUndefined();

    const unknownMethod = await testPlatform.onFetch('POST', 'valid', {}, { data: 'test' });
    expect(unknownMethod).toBeUndefined();

    // Configure and interval tests
    const standaloneDevices = registerDeviceSpy.mock.calls.map(([device]) => device).filter((device) => device.mode === 'server');
    const getDeviceByName = testPlatform.getDeviceByName.bind(testPlatform);
    const getDeviceByNameSpy = vi
      .spyOn(testPlatform, 'getDeviceByName')
      .mockImplementation((name) => standaloneDevices.find((device) => device.deviceName === name) ?? getDeviceByName(name));
    const flatLight = standaloneDevices.find((device) => device.id === 'LightServerFlat');
    const flatOutlet = standaloneDevices.find((device) => device.id === 'OutletServerFlat');
    const composedOutlet = standaloneDevices.find((device) => device.id === 'OutletServerComposed');
    if (!flatLight || !flatOutlet || !composedOutlet || !powerStripServer) throw new Error('Missing standalone server');
    const initialEnd = flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyImported')?.endTimestamp;
    if (initialEnd === undefined) throw new Error('Missing initial measurement end timestamp');
    for (const attribute of ['periodicEnergyImported', 'periodicEnergyExported'] as const) {
      expect(flatOutlet.getAttribute(ElectricalEnergyMeasurement, attribute)).toEqual({
        energy: 0,
        startTimestamp: initialEnd - testPlatform.config.setUpdateInterval,
        endTimestamp: initialEnd,
      });
    }
    const periodicEventSpy = vi.spyOn(flatOutlet, 'triggerEvent').mockResolvedValue(true);
    const initialImported = Number(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported')?.energy ?? 0);
    const initialExported = Number(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyExported')?.energy ?? 0);
    const periodStart = initialEnd + 1;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue((periodStart + testPlatform.config.setUpdateInterval) * 1000);
    await flatOutlet.setAttribute(ElectricalPowerMeasurement, 'activePower', 220_000);
    await testPlatform.intervalHandler();
    const energyImported = flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyImported');
    const energyExported = flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyExported');
    expect(energyImported).toEqual({
      energy: Math.round((220_000 * testPlatform.config.setUpdateInterval) / 3600),
      startTimestamp: periodStart,
      endTimestamp: periodStart + testPlatform.config.setUpdateInterval,
    });
    expect(energyExported).toEqual({ energy: 0, startTimestamp: periodStart, endTimestamp: periodStart + testPlatform.config.setUpdateInterval });
    expect(periodicEventSpy).toHaveBeenCalledTimes(2);
    expect(periodicEventSpy).toHaveBeenNthCalledWith(1, ElectricalEnergyMeasurement, 'periodicEnergyMeasured', { energyImported, energyExported }, flatOutlet.log);
    // The period energy is accumulated into the cumulative measurements and the cumulative event carries the same values.
    const cumulativeImported = { energy: initialImported + Number(energyImported?.energy ?? 0), endTimestamp: periodStart + testPlatform.config.setUpdateInterval };
    const cumulativeExported = { energy: initialExported, endTimestamp: periodStart + testPlatform.config.setUpdateInterval };
    expect(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported')).toEqual(cumulativeImported);
    expect(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyExported')).toEqual(cumulativeExported);
    expect(periodicEventSpy).toHaveBeenNthCalledWith(
      2,
      ElectricalEnergyMeasurement,
      'cumulativeEnergyMeasured',
      { energyImported: cumulativeImported, energyExported: cumulativeExported },
      flatOutlet.log,
    );
    // A callback before the configured duration still publishes the next non-overlapping period.
    const nextStart = periodStart + testPlatform.config.setUpdateInterval + 1;
    nowSpy.mockReturnValue((nextStart + 1) * 1000);
    await flatOutlet.setAttribute(ElectricalPowerMeasurement, 'activePower', 0);
    await testPlatform.intervalHandler();
    const nextMeasurement = { energy: 0, startTimestamp: nextStart, endTimestamp: nextStart + 1 };
    expect(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyImported')).toEqual(nextMeasurement);
    expect(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyExported')).toEqual(nextMeasurement);
    expect(periodicEventSpy).toHaveBeenCalledTimes(4);
    expect(periodicEventSpy).toHaveBeenNthCalledWith(
      3,
      ElectricalEnergyMeasurement,
      'periodicEnergyMeasured',
      { energyImported: nextMeasurement, energyExported: nextMeasurement },
      flatOutlet.log,
    );
    // No power in this period, so the cumulative energy does not grow but its timestamp moves on.
    expect(periodicEventSpy).toHaveBeenNthCalledWith(
      4,
      ElectricalEnergyMeasurement,
      'cumulativeEnergyMeasured',
      { energyImported: { ...cumulativeImported, endTimestamp: nextStart + 1 }, energyExported: { ...cumulativeExported, endTimestamp: nextStart + 1 } },
      flatOutlet.log,
    );
    // A clock stepping back before the previous period end still publishes a valid period (end >= start + 1).
    nowSpy.mockReturnValue((nextStart - 5) * 1000);
    await testPlatform.intervalHandler();
    const clampedMeasurement = { energy: 0, startTimestamp: nextStart - 6, endTimestamp: nextStart - 5 };
    expect(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyImported')).toEqual(clampedMeasurement);
    expect(flatOutlet.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyExported')).toEqual(clampedMeasurement);
    // Subsequent manual callbacks must also represent distinct measurement periods.
    let callbackTime = (nextStart + 1) * 1000;
    nowSpy.mockImplementation(() => {
      callbackTime += 2000;
      return callbackTime;
    });
    periodicEventSpy.mockRestore();
    const composedOnOff = composedOutlet.getChildEndpointById('OnOffChild');
    const composedSensor = composedOutlet.getChildEndpointById('ElectricalSensorChild');
    if (!composedOnOff || !composedSensor) throw new Error('Missing composed outlet children');
    for (const cluster of [Identify, Groups, ScenesManagement]) {
      expect(composedOnOff.hasClusterServer(cluster)).toBe(true);
    }
    const stripOutlets = Array.from({ length: 4 }, (_, index) => {
      const outlet = powerStripServer.getChildEndpointById(`onOff${index + 1}`);
      if (!outlet) throw new Error('Missing power-strip outlet');
      return outlet;
    });
    const stateSpies = [flatLight, flatOutlet, composedOnOff, ...stripOutlets].map((device) => vi.spyOn(device, 'getAttribute').mockReturnValue(false));
    const measurementSpies = [flatLight, flatOutlet, composedSensor, ...stripOutlets].map((device) => vi.spyOn(device, 'setCluster').mockResolvedValue(true));
    testPlatform.config.setUpdateInterval = 0;
    await testPlatform.onConfigure();
    for (const spy of measurementSpies) {
      expect(spy).toHaveBeenCalledWith(ElectricalPowerMeasurement, { activeCurrent: 0, activePower: 0 }, expect.anything());
      spy.mockClear();
    }
    for (const spy of stateSpies) spy.mockReturnValue(true);
    await testPlatform.onConfigure();
    for (const spy of measurementSpies) expect(spy).not.toHaveBeenCalled();
    for (const spy of [...stateSpies, ...measurementSpies]) spy.mockRestore();
    getDeviceByNameSpy.mockRestore();

    testPlatform.config.setUpdateInterval = 0.2; // Set a short interval of 200ms for testing
    await testPlatform.onConfigure();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Configuring platform ${config.name}...`);
    await flushAsync(); // Wait 250ms to ensure the interval has executed at least once
    // @ts-expect-error Accessing private property for testing
    clearInterval(testPlatform.interval);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Interval called');

    // Simulate multiple interval executions
    loggerInfoSpy.mockClear(); // Clear previous calls to loggerInfoSpy
    for (let i = 0; i < 10; i += 1) {
      await testPlatform.intervalHandler();
    }
    expect(loggerInfoSpy).toHaveBeenCalledWith('Interval called');

    // Verify measurements for all three device types across an off/on cycle.
    const electricalDevices = ['Switch 0', 'Outlet 0', 'Light 0'].map((name) => {
      const device = testPlatform.getDeviceByName(name);
      if (!device) throw new Error(`Missing test device ${name}`);
      return device;
    });
    const randomSpy = vi.spyOn(testPlatform, 'getRandomNumberInRange').mockImplementation((min) => min);
    for (const device of electricalDevices) {
      await device.setAttribute(OnOff, 'onOff', true);
      await device.setAttribute(OnOff, 'onOff', false);
      await vi.waitFor(() => {
        expect(device.getAttribute(ElectricalPowerMeasurement, 'activeCurrent')).toBe(0);
        expect(device.getAttribute(ElectricalPowerMeasurement, 'activePower')).toBe(0);
      });
      await device.setAttribute(OnOff, 'onOff', true);
      await vi.waitFor(() => {
        expect(device.getAttribute(ElectricalPowerMeasurement, 'activeCurrent')).toBe(2_500);
        expect(device.getAttribute(ElectricalPowerMeasurement, 'activePower')).toBe(550_000);
      });
    }
    for (const device of electricalDevices) {
      await device.setAttribute(OnOff, 'onOff', true);
      await device.setAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported', { energy: 10_000 });
    }
    await testPlatform.intervalHandler();
    for (const device of electricalDevices) {
      expect(device.getAttribute(OnOff, 'onOff')).toBe(false);
      expect(device.getAttribute(ElectricalPowerMeasurement, 'voltage')).toBe(220_000);
      expect(device.getAttribute(ElectricalPowerMeasurement, 'activeCurrent')).toBe(0);
      expect(device.getAttribute(ElectricalPowerMeasurement, 'activePower')).toBe(0);
      expect(Number(device.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported')?.energy)).toBe(10_000);
    }
    await testPlatform.intervalHandler();
    for (const device of electricalDevices) {
      expect(device.getAttribute(OnOff, 'onOff')).toBe(true);
      expect(device.getAttribute(ElectricalPowerMeasurement, 'activeCurrent')).toBe(20_000);
      expect(device.getAttribute(ElectricalPowerMeasurement, 'activePower')).toBe(4_400_000);
      expect(Number(device.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported')?.energy)).toBe(11_000);
    }
    for (const device of electricalDevices) {
      await device.setAttribute(OnOff, 'onOff', false);
      await device.setAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported', null);
    }
    testPlatform.config.setUpdateInterval = 0;
    await testPlatform.onConfigure();
    await testPlatform.intervalHandler();
    for (const device of electricalDevices) {
      expect(Number(device.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported')?.energy)).toBe(1_500_000);
    }
    // Devices already on need no power reset during configuration.
    for (const device of electricalDevices) await device.setAttribute(OnOff, 'onOff', true);
    await testPlatform.onConfigure();
    for (const device of electricalDevices) expect(device.getAttribute(OnOff, 'onOff')).toBe(true);

    // Empty batteries remain empty; missing power-source attributes are skipped.
    for (const device of electricalDevices.slice(1)) await device.setAttribute(PowerSource, 'batPercentRemaining', 0);
    await testPlatform.intervalHandler();
    for (const device of electricalDevices.slice(1)) expect(device.getAttribute(PowerSource, 'batPercentRemaining')).toBe(0);
    const powerSourceSpies = electricalDevices.map((device) => vi.spyOn(device, 'hasAttributeServer').mockReturnValue(false));
    await testPlatform.intervalHandler();
    for (const spy of powerSourceSpies) {
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    }

    // Missing initial measurements fall back to the configured period and zero energy.
    const readAttribute = flatOutlet.getAttribute.bind(flatOutlet);
    const missingMeasurementsSpy = vi.spyOn(flatOutlet, 'getAttribute').mockImplementation((cluster, attribute, logger) => {
      if (['periodicEnergyImported', 'cumulativeEnergyImported', 'cumulativeEnergyExported', 'activePower'].includes(attribute)) return null;
      return readAttribute(cluster, attribute, logger);
    });
    const findDeviceSpy = vi.spyOn(testPlatform, 'getDeviceByName').mockImplementation((name) => (name === 'Outlet Server Flat' ? flatOutlet : getDeviceByName(name)));
    testPlatform.config.setUpdateInterval = 30;
    const missingEnd = callbackTime / 1000 + 30;
    nowSpy.mockReturnValue(missingEnd * 1000);
    const missingEventSpy = vi.spyOn(flatOutlet, 'triggerEvent').mockResolvedValue(true);
    await testPlatform.intervalHandler();
    expect(missingEventSpy).toHaveBeenCalledWith(
      ElectricalEnergyMeasurement,
      'periodicEnergyMeasured',
      {
        energyImported: { energy: 0, startTimestamp: missingEnd - testPlatform.config.setUpdateInterval, endTimestamp: missingEnd },
        energyExported: { energy: 0, startTimestamp: missingEnd - testPlatform.config.setUpdateInterval, endTimestamp: missingEnd },
      },
      flatOutlet.log,
    );
    missingMeasurementsSpy.mockRestore();
    missingEventSpy.mockRestore();
    findDeviceSpy.mockRestore();
    // Invalid runtime input must not add a power-source cluster.
    const wiredSpy = vi.spyOn(flatOutlet, 'createDefaultPowerSourceWiredClusterServer');
    // @ts-expect-error Exercise an unsupported power-source type from untyped callers.
    testPlatform.addPowerSource(flatOutlet, 'unknown');
    expect(wiredSpy).not.toHaveBeenCalled();
    wiredSpy.mockRestore();
    randomSpy.mockRestore();
    registerDeviceSpy.mockRestore();

    nowSpy.mockRestore();
    await testPlatform.onShutdown('Closing test');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shutting down platform ${config.name} with reason: Closing test...`);
  }, 60000);
});
