/**
 * @file src/module.ts
 * @description This file contains the class TestPlatform.
 * @author Luca Liguori
 * @created 2024-05-30
 * @version 2.0.2
 * @license Apache-2.0
 *
 * Copyright 2023, 2024, 2025, 2026 Luca Liguori.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import {
  bridgedNode,
  colorTemperatureLight,
  electricalSensor,
  getSemtag,
  MatterbridgeDynamicPlatform,
  MatterbridgeEndpoint,
  modeSelect,
  onOffLight,
  onOffLightSwitch,
  onOffPlugInUnit,
  type PlatformConfig,
  type PlatformMatterbridge,
  powerSource,
} from 'matterbridge';
import { type AnsiLogger, CYAN, db, er, type LogLevel, nf } from 'matterbridge/logger';
import { CommonNumberTag } from 'matterbridge/matter';
import {
  BridgedDeviceBasicInformation,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  ModeSelect,
  OnOff,
  PowerSource,
  PowerTopology,
} from 'matterbridge/matter/clusters';
import { EndpointNumber } from 'matterbridge/matter/types';
import { fireAndForget, isValidString, waiter } from 'matterbridge/utils';

export type TestPlatformConfig = PlatformConfig & {
  noDevices: boolean;
  delayStart: boolean;
  longDelayStart: boolean;
  loadSwitches: number;
  loadOutlets: number;
  loadLights: number;
  whiteList: string[];
  blackList: string[];
  setUpdateInterval: number;
  enableServerDevices?: boolean;
  enableElectrical: boolean;
  enablePowerSource: boolean;
  enableModeSelect: boolean;
  enableReachable: boolean;
  throwLoad: boolean;
  throwStart: boolean;
  throwConfigure: boolean;
  throwShutdown: boolean;
};

/**
 * This is the standard interface for Matterbridge plugins.
 * Each plugin should export a default function that follows this signature.
 *
 * @param {PlatformMatterbridge} matterbridge - An instance of MatterBridge. This is the main interface for interacting with the MatterBridge system.
 * @param {AnsiLogger} log - An instance of AnsiLogger. This is used for logging messages in a format that can be displayed with ANSI color codes.
 * @param {PlatformConfig} config - The platform configuration.
 * @returns {TestPlatform} - An instance of the TestPlatform. This is the main interface for interacting with the test platform.
 */
export default function initializePlugin(matterbridge: PlatformMatterbridge, log: AnsiLogger, config: TestPlatformConfig): TestPlatform {
  return new TestPlatform(matterbridge, log, config);
}

export class TestPlatform extends MatterbridgeDynamicPlatform {
  private interval: NodeJS.Timeout | undefined;
  private reachable: boolean = true;

  // oxfmt-ignore
  constructor(matterbridge: PlatformMatterbridge, log: AnsiLogger, override config: TestPlatformConfig) {
    super(matterbridge, log, config);

    this.config.noDevices ??= false;
    this.config.delayStart ??= false;
    this.config.longDelayStart ??= false;
    this.config.loadSwitches ??= 1;
    this.config.loadOutlets ??= 1;
    this.config.loadLights ??= 1;
    this.config.whiteList ??= [];
    this.config.blackList ??= [];
    this.config.setUpdateInterval ??= 60;
    this.config.enableServerDevices ??= false;
    this.config.enableElectrical ??= true;
    this.config.enablePowerSource ??= true;
    this.config.enableModeSelect ??= true;
    this.config.enableReachable ??= true;
    this.config.throwLoad ??= false;
    this.config.throwStart ??= false;
    this.config.throwConfigure ??= false;
    this.config.throwShutdown ??= false;
    this.config.debug ??= false;
    this.config.unregisterOnShutdown ??= false;

    // Verify that Matterbridge is the correct version
    if (typeof this.verifyMatterbridgeVersion !== 'function' || !this.verifyMatterbridgeVersion('3.11.0')) {
      throw new Error(`The test plugin requires Matterbridge version >= "3.11.0". Please update Matterbridge to the latest version in the frontend.`);
    }

    this.log.info(`Initializing platform ${this.config.name}...`);
    this.log.debug('- with matterbridge version ', matterbridge.matterbridgeVersion);
    this.log.debug('- with config:', this.config);
    this.log.debug('- with noDevice:', this.config.noDevices);
    this.log.debug('- with delayStart:', this.config.delayStart);
    this.log.debug('- with enableServerDevices:', this.config.enableServerDevices);
    this.log.debug('- with enableElectrical:', this.config.enableElectrical);
    this.log.debug('- with enableModeSelect:', this.config.enableModeSelect);
    this.log.debug('- with enablePowerSource:', this.config.enablePowerSource);
    this.log.debug('- with loadSwitches:', this.config.loadSwitches);
    this.log.debug('- with loadOutlets:', this.config.loadOutlets);
    this.log.debug('- with loadLights:', this.config.loadLights);
    this.log.debug('- with setUpdateInterval:', this.config.setUpdateInterval);
    this.log.debug('- with throwLoad:', this.config.throwLoad);
    this.log.debug('- with throwStart:', this.config.throwStart);
    this.log.debug('- with throwConfigure:', this.config.throwConfigure);
    this.log.debug('- with throwShutdown:', this.config.throwShutdown);

    if (this.config.throwLoad) {
      setImmediate(() => {
        fireAndForget(this.onShutdown('Throwing error in load'), this.log, 'Throwing error in load');
      });
      throw new Error('Throwing error in load');
    }

    this.log.info(`Platform ${this.config.name} initialized successfully`);
  }

  /**
   * This method must be overridden in the extended class.
   * It is called when the platform is started.
   * Use this method to create the MatterbridgeDevice and call this.registerDevice().
   *
   * @param {string} [reason] - The reason for starting.
   * @throws {Error} - Throws an error if the method is not overridden.
   */
  override async onStart(reason?: string): Promise<void> {
    this.log.info(`Starting platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);

    if (this.config.throwStart) {
      await this.onShutdown('Throwing error in start');
      throw new Error('Throwing error in start');
    }

    /* v8 ignore next */
    if (this.config.delayStart) await waiter('Delay start', () => false, false, 20000, 1000);

    /* v8 ignore next */
    if (this.config.longDelayStart) await waiter('Long delay start', () => false, false, 150000, 1000);

    // Clear the select
    await this.ready;
    await this.clearSelect();

    for (let i = 0; i < this.config.loadSwitches; i += 1) {
      this.setSelectDevice('serial_switch_' + i, 'Switch ' + i);
      if (!this.validateDevice('Switch ' + i)) continue;
      const switchDevice = new MatterbridgeEndpoint(
        [onOffLightSwitch, bridgedNode, ...(this.config.enableElectrical ? [electricalSensor] : []), ...(this.config.enablePowerSource ? [powerSource] : [])],
        { id: 'Switch' + i },
        this.config.debug,
      );
      switchDevice.log.logName = 'Switch' + i;
      switchDevice.configUrl = '/plugins/matterbridge-test?name=Switch' + i + '&serial=serial_switch_' + i;
      switchDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        'Switch ' + i,
        'serial_switch_' + i,
        0xfff1,
        'Matterbridge',
        'Matterbridge test plugin',
        Number.parseInt(this.version.replace(/\D/g, '')),
        this.version,
        Number.parseInt(this.matterbridge.matterbridgeVersion.replace(/\D/g, '')),
        this.matterbridge.matterbridgeVersion,
      );
      // Extraneous server cluster for Apple Home app to recognize the device as a switch and not a plug.
      // The on/off cluster server will be removed from required clusters of onOffSwitch in a future release.
      if (process.env.MATTERBRIDGE_CHIP_TEST !== '1') switchDevice.createDefaultOnOffClusterServer(true);
      switchDevice.addCommandHandler('identify', (data) => {
        this.log.info(`Received identify command request ${data.request.identifyTime} for endpoint ${data.endpoint?.number}`);
      });
      switchDevice.addCommandHandler('on', (data) => {
        this.log.info(`Received on command for endpoint ${data.endpoint?.number}`);
      });
      switchDevice.addCommandHandler('off', (data) => {
        this.log.info(`Received off command for endpoint ${data.endpoint?.number}`);
      });
      if (this.config.enableElectrical) this.addElectricalMeasurements(switchDevice);
      if (this.config.enablePowerSource) this.addPowerSource(switchDevice, 'wired');
      if (this.config.enableModeSelect) {
        const composed = this.addModeSelect(switchDevice, 'Switch ' + i);
        composed.addCommandHandler('changeToMode', (data) => {
          this.log.info(`Received changeToMode command with request ${data.request.newMode} for endpoint ${data.endpoint?.number}`);
        });
      }
      switchDevice.addRequiredClusters();
      if (this.config.enableElectrical && switchDevice.hasClusterServer(OnOff)) {
        switchDevice.subscribeAttribute(OnOff, 'onOff', (value) => {
          this.log.info(`${switchDevice.deviceName} onOff attribute changed to ${value}`);
          fireAndForget(
            switchDevice.setCluster(ElectricalPowerMeasurement, { activeCurrent: value ? 2_500 : 0, activePower: value ? 550_000 : 0 }, switchDevice.log),
            this.log,
            'Error updating electrical measurements',
          );
        });
      }
      if (!this.config.noDevices) {
        await this.registerDevice(switchDevice);
      }
    }

    for (let i = 0; i < this.config.loadOutlets; i += 1) {
      this.setSelectDevice('serial_outlet_' + i, 'Outlet ' + i);
      if (!this.validateDevice('Outlet ' + i)) continue;
      const outletDevice = new MatterbridgeEndpoint(
        [onOffPlugInUnit, bridgedNode, ...(this.config.enableElectrical ? [electricalSensor] : []), ...(this.config.enablePowerSource ? [powerSource] : [])],
        { id: 'Outlet' + i },
        this.config.debug,
      );
      outletDevice.log.logName = 'Outlet' + i;
      outletDevice.configUrl = '/plugins/matterbridge-test?name=Outlet' + i + '&serial=serial_outlet_' + i;
      outletDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        'Outlet ' + i,
        'serial_outlet_' + i,
        0xfff1,
        'Matterbridge',
        'Matterbridge test plugin',
        Number.parseInt(this.version.replace(/\D/g, '')),
        this.version,
        Number.parseInt(this.matterbridge.matterbridgeVersion.replace(/\D/g, '')),
        this.matterbridge.matterbridgeVersion,
      );
      outletDevice.createDefaultOnOffClusterServer(true);
      outletDevice.addCommandHandler('identify', (data) => {
        this.log.info(`Received identify command request ${data.request.identifyTime} for endpoint ${data.endpoint?.number}`);
      });
      outletDevice.addCommandHandler('on', (data) => {
        this.log.info(`Received on command for endpoint ${data.endpoint?.number}`);
      });
      outletDevice.addCommandHandler('off', (data) => {
        this.log.info(`Received off command for endpoint ${data.endpoint?.number}`);
      });
      if (this.config.enableElectrical) this.addElectricalMeasurements(outletDevice);
      if (this.config.enablePowerSource) this.addPowerSource(outletDevice, 'replaceable');
      if (this.config.enableModeSelect) {
        const composed = this.addModeSelect(outletDevice, 'Outlet ' + i);
        composed.addCommandHandler('changeToMode', (data) => {
          this.log.info(`Received command changeToMode with request ${data.request.newMode} for endpoint ${data.endpoint?.number}`);
        });
      }
      outletDevice.addRequiredClusters();
      if (this.config.enableElectrical && outletDevice.hasClusterServer(OnOff)) {
        outletDevice.subscribeAttribute(OnOff, 'onOff', (value) => {
          this.log.info(`${outletDevice.deviceName} onOff attribute changed to ${value}`);
          fireAndForget(
            outletDevice.setCluster(ElectricalPowerMeasurement, { activeCurrent: value ? 2_500 : 0, activePower: value ? 550_000 : 0 }, outletDevice.log),
            this.log,
            'Error updating electrical measurements',
          );
        });
      }
      if (!this.config.noDevices) {
        await this.registerDevice(outletDevice);
      }
    }

    for (let i = 0; i < this.config.loadLights; i += 1) {
      this.setSelectDevice('serial_light_' + i, 'Light ' + i);
      if (!this.validateDevice('Light ' + i)) continue;
      const lightDevice = new MatterbridgeEndpoint(
        [colorTemperatureLight, bridgedNode, ...(this.config.enableElectrical ? [electricalSensor] : []), ...(this.config.enablePowerSource ? [powerSource] : [])],
        { id: 'Light' + i },
        this.config.debug,
      );
      lightDevice.log.logName = 'Light' + i;
      lightDevice.configUrl = '/plugins/matterbridge-test?name=Light' + i + '&serial=serial_light_' + i;
      lightDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        'Light ' + i,
        'serial_light_' + i,
        0xfff1,
        'Matterbridge',
        'Matterbridge test plugin',
        Number.parseInt(this.version.replace(/\D/g, '')),
        this.version,
        Number.parseInt(this.matterbridge.matterbridgeVersion.replace(/\D/g, '')),
        this.matterbridge.matterbridgeVersion,
      );
      lightDevice.createDefaultOnOffClusterServer(true);
      lightDevice.addCommandHandler('identify', (data) => {
        this.log.info(`Received identify command request ${data.request.identifyTime} for endpoint ${data.endpoint?.number}`);
      });
      lightDevice.addCommandHandler('on', (data) => {
        this.log.info(`Received on command for endpoint ${data.endpoint?.number}`);
      });
      lightDevice.addCommandHandler('off', (data) => {
        this.log.info(`Received off command for endpoint ${data.endpoint?.number}`);
      });
      lightDevice.addCommandHandler('moveToLevel', (data) => {
        this.log.info(`Received moveToLevel command request ${data.request.level} for endpoint ${data.endpoint?.number}`);
      });
      lightDevice.addCommandHandler('moveToLevelWithOnOff', (data) => {
        this.log.info(`Received moveToLevelWithOnOff command request ${data.request.level} for endpoint ${data.endpoint?.number}`);
      });
      lightDevice.addCommandHandler('moveToColor', ({ request: { colorX, colorY } }) => {
        this.log.info(`Received moveToColor command request X ${colorX / 65536} Y ${colorY / 65536}`);
      });
      lightDevice.addCommandHandler('moveToHueAndSaturation', ({ request: { hue, saturation } }) => {
        this.log.info(`Received moveToHueAndSaturation command request hue ${hue} saturation ${saturation}`);
      });
      lightDevice.addCommandHandler('moveToHue', ({ request: { hue } }) => {
        this.log.info(`Received moveToHue command request ${hue}`);
      });
      lightDevice.addCommandHandler('moveToSaturation', ({ request: { saturation } }) => {
        this.log.info(`Received moveToSaturation command request ${saturation}`);
      });
      lightDevice.addCommandHandler('moveToColorTemperature', ({ request }) => {
        this.log.info(`Received moveToColorTemperature command request ${request.colorTemperatureMireds}`);
      });

      if (this.config.enableElectrical) this.addElectricalMeasurements(lightDevice);
      if (this.config.enablePowerSource) this.addPowerSource(lightDevice, 'rechargeable');
      if (this.config.enableModeSelect) {
        const composed = this.addModeSelect(lightDevice, 'Light ' + i);
        composed.addCommandHandler('changeToMode', (data) => {
          this.log.info(`Received command changeToMode with request ${data.request.newMode} for endpoint ${data.endpoint?.number}`);
        });
      }
      lightDevice.addRequiredClusters();
      if (this.config.enableElectrical && lightDevice.hasClusterServer(OnOff)) {
        lightDevice.subscribeAttribute(OnOff, 'onOff', (value) => {
          this.log.info(`${lightDevice.deviceName} onOff attribute changed to ${value}`);
          fireAndForget(
            lightDevice.setCluster(ElectricalPowerMeasurement, { activeCurrent: value ? 2_500 : 0, activePower: value ? 550_000 : 0 }, lightDevice.log),
            this.log,
            'Error updating electrical measurements',
          );
        });
      }
      if (!this.config.noDevices) {
        await this.registerDevice(lightDevice);
      }
    }

    /* v8 ignore else */
    if (this.config.enableServerDevices) {
      const CONFIGURATION_VERSION = 3;
      const lightServerFlat = new MatterbridgeEndpoint(
        [onOffLight, powerSource, electricalSensor],
        { id: 'LightServerFlat', number: EndpointNumber(1000), mode: 'server', tagList: [getSemtag(CommonNumberTag.One)] },
        this.config.debug,
      );
      lightServerFlat.log.logName = 'LightServerFlat';
      lightServerFlat.createDefaultBasicInformationClusterServer(
        'Light Server Flat',
        'serial_light_server_flat',
        0xfff1,
        'Matterbridge',
        0x8000,
        'Matterbridge test plugin',
        Number.parseInt(this.version.replace(/\D/g, '')),
        this.version,
        Number.parseInt(this.matterbridge.matterbridgeVersion.replace(/\D/g, '')),
        this.matterbridge.matterbridgeVersion,
        undefined,
        undefined,
        CONFIGURATION_VERSION,
      );
      lightServerFlat.createDefaultOnOffClusterServer(true);
      this.addPowerSource(lightServerFlat, 'wired');
      this.addElectricalMeasurements(lightServerFlat, PowerTopology.Feature.NodeTopology, [EndpointNumber(1000)], [], 220_000, 1_000, 220_000, 50_000, 1_000_000, 0);
      lightServerFlat.addRequiredClusters();
      lightServerFlat.subscribeAttribute(OnOff, 'onOff', (value) => {
        this.log.info(`LightServerFlat onOff attribute changed to ${value}`);
        fireAndForget(
          lightServerFlat.setCluster(ElectricalPowerMeasurement, { activeCurrent: value ? 1_000 : 0, activePower: value ? 220_000 : 0 }, lightServerFlat.log),
          this.log,
          'Error updating LightServerFlat electrical measurements',
        );
      });
      if (!this.config.noDevices) {
        await this.registerDevice(lightServerFlat);
      }

      const outletServerFlat = new MatterbridgeEndpoint(
        [onOffPlugInUnit, powerSource, electricalSensor],
        { id: 'OutletServerFlat', number: EndpointNumber(1100), mode: 'server', tagList: [getSemtag(CommonNumberTag.Two)] },
        this.config.debug,
      );
      outletServerFlat.log.logName = 'OutletServerFlat';
      outletServerFlat.createDefaultBasicInformationClusterServer(
        'Outlet Server Flat',
        'serial_outlet_server_flat',
        0xfff1,
        'Matterbridge',
        0x8000,
        'Matterbridge test plugin',
        Number.parseInt(this.version.replace(/\D/g, '')),
        this.version,
        Number.parseInt(this.matterbridge.matterbridgeVersion.replace(/\D/g, '')),
        this.matterbridge.matterbridgeVersion,
        undefined,
        undefined,
        CONFIGURATION_VERSION,
      );
      outletServerFlat.createDefaultOnOffClusterServer(true);
      this.addPowerSource(outletServerFlat, 'wired');
      // Unix seconds; Matter.js converts to the Matter epoch when encoding.
      const endTimestamp = Math.floor(Date.now() / 1000);
      // Clamp the start so endTimestamp >= startTimestamp + 1 holds even when the update interval is 0.
      const startTimestamp = Math.floor(Math.min(endTimestamp - this.config.setUpdateInterval, endTimestamp - 1));
      this.addElectricalMeasurements(
        outletServerFlat,
        PowerTopology.Feature.NodeTopology,
        [EndpointNumber(1100)],
        [],
        220_000,
        1_000,
        220_000,
        50_000,
        1_000_000,
        0,
        { energy: 0, startTimestamp, endTimestamp },
        { energy: 0, startTimestamp, endTimestamp },
      );
      outletServerFlat.addRequiredClusters();
      outletServerFlat.subscribeAttribute(OnOff, 'onOff', (value) => {
        this.log.info(`OutletServerFlat onOff attribute changed to ${value}`);
        fireAndForget(
          outletServerFlat.setCluster(ElectricalPowerMeasurement, { activeCurrent: value ? 1_000 : 0, activePower: value ? 220_000 : 0 }, outletServerFlat.log),
          this.log,
          'Error updating OutletServerFlat electrical measurements',
        );
      });
      if (!this.config.noDevices) {
        await this.registerDevice(outletServerFlat);
      }

      const outletServerComposed = new MatterbridgeEndpoint(
        [powerSource],
        { id: 'OutletServerComposed', number: EndpointNumber(1200), mode: 'server', tagList: [getSemtag(CommonNumberTag.Three)] },
        this.config.debug,
      );
      outletServerComposed.log.logName = 'OutletServerComposed';
      outletServerComposed.createDefaultBasicInformationClusterServer(
        'Outlet Server Composed',
        'serial_outlet_server_composed',
        0xfff1,
        'Matterbridge',
        0x8000,
        'Matterbridge test plugin',
        Number.parseInt(this.version.replace(/\D/g, '')),
        this.version,
        Number.parseInt(this.matterbridge.matterbridgeVersion.replace(/\D/g, '')),
        this.matterbridge.matterbridgeVersion,
        undefined,
        undefined,
        CONFIGURATION_VERSION,
      );
      this.addPowerSource(outletServerComposed, 'wired');

      const onOffChild = outletServerComposed.addChildDeviceType('OnOffChild', [onOffPlugInUnit], { id: 'OnOffChild', number: EndpointNumber(1201) });
      onOffChild.createDefaultOnOffClusterServer(true);
      onOffChild.addRequiredClusters();

      const electricalSensorChild = outletServerComposed.addChildDeviceType('ElectricalSensorChild', [electricalSensor], {
        id: 'ElectricalSensorChild',
        number: EndpointNumber(1202),
      });
      this.addElectricalMeasurements(
        electricalSensorChild,
        PowerTopology.Feature.NodeTopology,
        [EndpointNumber(1200), EndpointNumber(1201), EndpointNumber(1202)],
        [],
        220_000,
        1_000,
        220_000,
        50_000,
        1_000_000,
        0,
      );

      electricalSensorChild.addRequiredClusters();
      outletServerComposed.addRequiredClusters();
      onOffChild.subscribeAttribute(OnOff, 'onOff', (value) => {
        this.log.info(`OutletServerComposed onOff attribute changed to ${value}`);
        fireAndForget(
          electricalSensorChild.setCluster(ElectricalPowerMeasurement, { activeCurrent: value ? 1_000 : 0, activePower: value ? 220_000 : 0 }, electricalSensorChild.log),
          this.log,
          'Error updating OutletServerComposed electrical measurements',
        );
      });
      if (!this.config.noDevices) {
        await this.registerDevice(outletServerComposed);
      }

      const powerStripServer = new MatterbridgeEndpoint(
        [powerSource],
        { id: 'PowerStripServer', number: EndpointNumber(1300), mode: 'server', tagList: [getSemtag(CommonNumberTag.Four)] },
        this.config.debug,
      );
      powerStripServer.log.logName = 'PowerStripServer';
      powerStripServer.createDefaultBasicInformationClusterServer(
        'Power Strip Server',
        'serial_power_strip_server',
        0xfff1,
        'Matterbridge',
        0x8000,
        'Matterbridge test plugin',
        Number.parseInt(this.version.replace(/\D/g, '')),
        this.version,
        Number.parseInt(this.matterbridge.matterbridgeVersion.replace(/\D/g, '')),
        this.matterbridge.matterbridgeVersion,
        undefined,
        undefined,
        CONFIGURATION_VERSION,
      );
      this.addPowerSource(powerStripServer, 'wired');

      const outletTags = [CommonNumberTag.One, CommonNumberTag.Two, CommonNumberTag.Three, CommonNumberTag.Four];
      for (let index = 1; index <= 4; index++) {
        const id = `onOff${index}`;
        const number = EndpointNumber(1300 + index);
        const outlet = powerStripServer.addChildDeviceType(id, [onOffPlugInUnit, electricalSensor], {
          id,
          number,
          tagList: [getSemtag(outletTags[index - 1])],
        });
        outlet.createDefaultOnOffClusterServer(true);
        this.addElectricalMeasurements(outlet, PowerTopology.Feature.TreeTopology, [], [], 220_000, 1_000, 220_000, 50_000, 1_000_000, 0);
        outlet.addRequiredClusters();
        outlet.subscribeAttribute(OnOff, 'onOff', (value) => {
          this.log.info(`PowerStripServer ${id} onOff attribute changed to ${value}`);
          fireAndForget(
            outlet.setCluster(ElectricalPowerMeasurement, { activeCurrent: value ? 1_000 : 0, activePower: value ? 220_000 : 0 }, outlet.log),
            this.log,
            `Error updating PowerStripServer ${id} electrical measurements`,
          );
        });
      }

      powerStripServer.addRequiredClusters();
      if (!this.config.noDevices) {
        await this.registerDevice(powerStripServer);
      }
    }

    this.log.info(`Finished starting platform ${this.config.name} with ${this.getDevices().length} devices:`);
    for (const device of this.getDevices()) {
      this.log.info(`- device ${device.deviceName} with serial ${device.serialNumber}`);
    }
    this.log.info(`Platform ${this.config.name} started successfully`);
  }

  addPowerSource(device: MatterbridgeEndpoint, type: 'wired' | 'replaceable' | 'rechargeable'): void {
    if (type === 'wired') device.createDefaultPowerSourceWiredClusterServer(PowerSource.WiredCurrentType.Ac);
    else if (type === 'replaceable') device.createDefaultPowerSourceReplaceableBatteryClusterServer(100);
    else if (type === 'rechargeable') device.createDefaultPowerSourceRechargeableBatteryClusterServer(100);
  }

  addElectricalMeasurements(
    device: MatterbridgeEndpoint,
    feature: PowerTopology.Feature = PowerTopology.Feature.TreeTopology,
    availableEndpoints: EndpointNumber[] = [],
    activeEndpoints: EndpointNumber[] = [],
    voltage: number | bigint | null = null,
    current: number | bigint | null = null,
    power: number | bigint | null = null,
    frequency: number | bigint | null = null,
    energyImported: number | bigint | null = null,
    energyExported: number | bigint | null = null,
    periodicEnergyImported?: ElectricalEnergyMeasurement.EnergyMeasurement | null,
    periodicEnergyExported?: ElectricalEnergyMeasurement.EnergyMeasurement | null,
  ): void {
    device.createDefaultPowerTopologyClusterServer(feature, availableEndpoints, activeEndpoints);
    device.createDefaultElectricalPowerMeasurementClusterServer(voltage ?? 220 * 1000, current ?? 2.5 * 1000, power ?? 220 * 2.5 * 1000, frequency ?? 50 * 1000);
    device.createDefaultElectricalEnergyMeasurementClusterServer(energyImported ?? 1500 * 1000, energyExported ?? 0, periodicEnergyImported, periodicEnergyExported);
  }

  addModeSelect(device: MatterbridgeEndpoint, description: string): MatterbridgeEndpoint {
    const composed = new MatterbridgeEndpoint(modeSelect, { id: device.id + '_modeSelect' }, this.config.debug);
    composed.createDefaultModeSelectClusterServer(
      description + ' Led Mode Select',
      [
        { label: 'Led ON', mode: 1, semanticTags: [] },
        { label: 'Led OFF', mode: 2, semanticTags: [] },
      ],
      1,
      1,
    );
    composed.addRequiredClusters();
    device.parts.add(composed);
    return composed;
  }

  getRandomNumberInRange = (min: number, max: number): number => {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  };

  async intervalHandler(): Promise<void> {
    this.log.info('Interval called');
    for (let i = 0; i < this.config.loadSwitches; i += 1) {
      const device = this.getDeviceByName('Switch ' + i);
      const previousState = device?.getAttribute(OnOff, 'onOff');
      const state = !previousState;
      await device?.setAttribute(OnOff, 'onOff', state, device?.log);
      if (this.config.enableReachable) await device?.setAttribute(BridgedDeviceBasicInformation, 'reachable', this.reachable, device?.log);
      if (this.config.enableElectrical) {
        const voltage = this.getRandomNumberInRange(220, 240);
        const current = this.getRandomNumberInRange(20, 30) * Number(state);
        await device?.setCluster(ElectricalPowerMeasurement, { voltage: voltage * 1000, activeCurrent: current * 1000, activePower: voltage * current * 1000 }, device.log);
        const cumulativeEnergy = device?.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported', device.log);
        await device?.setAttribute(
          ElectricalEnergyMeasurement,
          'cumulativeEnergyImported',
          { energy: cumulativeEnergy ? Number(cumulativeEnergy.energy) + 1000 * Number(state) : 1500 * 1000 },
          device.log,
        );
      }
      if (this.config.enableModeSelect) {
        const composed = device?.getChildEndpointById(device.id + '_modeSelect');
        const currentMode = composed?.getAttribute(ModeSelect, 'currentMode', device?.log);
        await composed?.setAttribute(ModeSelect, 'currentMode', currentMode === 1 ? 2 : 1, device?.log);
      }
      if (this.config.enablePowerSource) {
        if (device?.hasAttributeServer(PowerSource, 'wiredCurrentType')) {
          const type = device?.getAttribute(PowerSource, 'wiredCurrentType', device?.log);
          await device?.setAttribute(PowerSource, 'wiredCurrentType', type === PowerSource.WiredCurrentType.Ac ? PowerSource.WiredCurrentType.Dc : PowerSource.WiredCurrentType.Ac);
          await device?.setAttribute(PowerSource, 'description', type === PowerSource.WiredCurrentType.Ac ? 'AC Power' : 'DC Power');
        }
      }
    }
    for (let i = 0; i < this.config.loadOutlets; i += 1) {
      const device = this.getDeviceByName('Outlet ' + i);
      const previousState = device?.getAttribute(OnOff, 'onOff');
      const state = !previousState;
      await device?.setAttribute(OnOff, 'onOff', state, device?.log);
      if (this.config.enableReachable) await device?.setAttribute(BridgedDeviceBasicInformation, 'reachable', this.reachable, device?.log);
      if (this.config.enableElectrical) {
        const voltage = this.getRandomNumberInRange(220, 240);
        const current = this.getRandomNumberInRange(20, 30) * Number(state);
        await device?.setCluster(ElectricalPowerMeasurement, { voltage: voltage * 1000, activeCurrent: current * 1000, activePower: voltage * current * 1000 }, device.log);
        const cumulativeEnergy = device?.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported', device.log);
        await device?.setAttribute(
          ElectricalEnergyMeasurement,
          'cumulativeEnergyImported',
          { energy: cumulativeEnergy ? Number(cumulativeEnergy.energy) + 1000 * Number(state) : 1500 * 1000 },
          device.log,
        );
      }
      if (this.config.enableModeSelect) {
        const composed = device?.getChildEndpointById(device.id + '_modeSelect');
        const currentMode = composed?.getAttribute(ModeSelect, 'currentMode', device?.log);
        await composed?.setAttribute(ModeSelect, 'currentMode', currentMode === 1 ? 2 : 1, device?.log);
      }
      if (this.config.enablePowerSource) {
        if (device?.hasAttributeServer(PowerSource, 'batPercentRemaining')) {
          const battery = device?.getAttribute(PowerSource, 'batPercentRemaining', device?.log);
          if (battery) {
            await device?.setAttribute(PowerSource, 'batPercentRemaining', battery + 20 > 200 ? 20 : battery + 20, device?.log);
            await device?.setAttribute(PowerSource, 'batChargeLevel', battery + 20 > 200 ? PowerSource.BatChargeLevel.Critical : PowerSource.BatChargeLevel.Ok, device?.log);
          }
        }
      }
    }
    for (let i = 0; i < this.config.loadLights; i += 1) {
      const device = this.getDeviceByName('Light ' + i);
      const previousState = device?.getAttribute(OnOff, 'onOff');
      const state = !previousState;
      await device?.setAttribute(OnOff, 'onOff', state, device?.log);
      if (this.config.enableReachable) await device?.setAttribute(BridgedDeviceBasicInformation, 'reachable', this.reachable, device?.log);
      if (this.config.enableElectrical) {
        const voltage = this.getRandomNumberInRange(220, 240);
        const current = this.getRandomNumberInRange(20, 30) * Number(state);
        await device?.setCluster(ElectricalPowerMeasurement, { voltage: voltage * 1000, activeCurrent: current * 1000, activePower: voltage * current * 1000 }, device.log);
        const cumulativeEnergy = device?.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported', device.log);
        await device?.setAttribute(
          ElectricalEnergyMeasurement,
          'cumulativeEnergyImported',
          { energy: cumulativeEnergy ? Number(cumulativeEnergy.energy) + 1000 * Number(state) : 1500 * 1000 },
          device.log,
        );
      }
      if (this.config.enableModeSelect) {
        const composed = device?.getChildEndpointById(device.id + '_modeSelect');
        const currentMode = composed?.getAttribute(ModeSelect, 'currentMode', device?.log);
        await composed?.setAttribute(ModeSelect, 'currentMode', currentMode === 1 ? 2 : 1, device?.log);
      }
      if (this.config.enablePowerSource) {
        if (device?.hasAttributeServer(PowerSource, 'batPercentRemaining')) {
          const battery = device?.getAttribute(PowerSource, 'batPercentRemaining', device?.log);
          if (battery) {
            await device?.setAttribute(PowerSource, 'batPercentRemaining', battery + 20 > 200 ? 20 : battery + 20, device?.log);
            await device?.setAttribute(PowerSource, 'batChargeLevel', battery + 20 > 200 ? PowerSource.BatChargeLevel.Critical : PowerSource.BatChargeLevel.Ok, device?.log);
          }
        }
      }
    }
    // Publish flat outlet periodic energy measurements on each interval callback.
    const outletServerFlat = this.getDeviceByName('Outlet Server Flat');
    if (outletServerFlat) {
      // Start one second after the previous period end, using Unix timestamps in seconds.
      const previous = outletServerFlat.getAttribute(ElectricalEnergyMeasurement, 'periodicEnergyImported', outletServerFlat.log);
      const endTimestamp = Math.floor(Date.now() / 1000);
      // Clamp the start so endTimestamp >= startTimestamp + 1 always holds (interval 0, callbacks in the same second, clock stepping back).
      const startTimestamp = Math.floor(
        Math.min(previous?.endTimestamp === undefined ? endTimestamp - this.config.setUpdateInterval : previous.endTimestamp + 1, endTimestamp - 1),
      );
      // Estimate imported energy in mWh from the current power in mW and elapsed seconds.
      const activePower = outletServerFlat.getAttribute(ElectricalPowerMeasurement, 'activePower', outletServerFlat.log);
      const energyImported = {
        energy: Math.round((Math.max(0, Number(activePower ?? 0)) * (endTimestamp - startTimestamp)) / 3600),
        startTimestamp,
        endTimestamp,
      };
      // This outlet consumes energy only; both measurements cover the same period.
      const energyExported = { energy: 0, startTimestamp, endTimestamp };
      // Update both attributes before emitting the event with identical measurement values.
      await outletServerFlat.setAttribute(ElectricalEnergyMeasurement, 'periodicEnergyImported', energyImported, outletServerFlat.log);
      await outletServerFlat.setAttribute(ElectricalEnergyMeasurement, 'periodicEnergyExported', energyExported, outletServerFlat.log);
      await outletServerFlat.triggerEvent(ElectricalEnergyMeasurement, 'periodicEnergyMeasured', { energyImported, energyExported }, outletServerFlat.log);
      // Accumulate the period energy into the cumulative measurements, then emit the cumulative event with identical values.
      const previousImported = outletServerFlat.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported', outletServerFlat.log);
      const previousExported = outletServerFlat.getAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyExported', outletServerFlat.log);
      const cumulativeImported = { energy: Number(previousImported?.energy ?? 0) + energyImported.energy, endTimestamp };
      const cumulativeExported = { energy: Number(previousExported?.energy ?? 0) + energyExported.energy, endTimestamp };
      await outletServerFlat.setAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyImported', cumulativeImported, outletServerFlat.log);
      await outletServerFlat.setAttribute(ElectricalEnergyMeasurement, 'cumulativeEnergyExported', cumulativeExported, outletServerFlat.log);
      await outletServerFlat.triggerEvent(
        ElectricalEnergyMeasurement,
        'cumulativeEnergyMeasured',
        { energyImported: cumulativeImported, energyExported: cumulativeExported },
        outletServerFlat.log,
      );
    }
    this.reachable = !this.reachable;
  }
  /**
   * This method can be overridden in the extended class. Call super.onConfigure() to run checkEndpointNumbers().
   * It is called after the platform has started.
   * Use this method to perform any configuration of your devices.
   */
  override async onConfigure(): Promise<void> {
    await super.onConfigure();
    this.log.info(`Configuring platform ${this.config.name}...`);
    if (this.config.throwConfigure) {
      await this.onShutdown('Throwing error in configure');
      throw new Error('Throwing error in configure');
    }
    for (let i = 0; i < this.config.loadSwitches; i += 1) {
      const device = this.getDeviceByName('Switch ' + i);
      const state = device?.getAttribute(OnOff, 'onOff', device?.log);
      if (state !== true) {
        await device?.setCluster(ElectricalPowerMeasurement, { activeCurrent: 0, activePower: 0 }, device.log);
      }
    }
    for (let i = 0; i < this.config.loadOutlets; i += 1) {
      const device = this.getDeviceByName('Outlet ' + i);
      const state = device?.getAttribute(OnOff, 'onOff', device?.log);
      if (state !== true) {
        await device?.setCluster(ElectricalPowerMeasurement, { activeCurrent: 0, activePower: 0 }, device.log);
      }
    }
    for (let i = 0; i < this.config.loadLights; i += 1) {
      const device = this.getDeviceByName('Light ' + i);
      const state = device?.getAttribute(OnOff, 'onOff', device?.log);
      if (state !== true) {
        await device?.setCluster(ElectricalPowerMeasurement, { activeCurrent: 0, activePower: 0 }, device.log);
      }
    }
    for (const name of ['Light Server Flat', 'Outlet Server Flat']) {
      const device = this.getDeviceByName(name);
      if (device?.getAttribute(OnOff, 'onOff', device.log) !== true) {
        await device?.setCluster(ElectricalPowerMeasurement, { activeCurrent: 0, activePower: 0 }, device.log);
      }
    }
    const outletServerComposed = this.getDeviceByName('Outlet Server Composed');
    const onOffChild = outletServerComposed?.getChildEndpointById('OnOffChild');
    const electricalSensorChild = outletServerComposed?.getChildEndpointById('ElectricalSensorChild');
    if (onOffChild?.getAttribute(OnOff, 'onOff', onOffChild.log) !== true) {
      await electricalSensorChild?.setCluster(ElectricalPowerMeasurement, { activeCurrent: 0, activePower: 0 }, electricalSensorChild.log);
    }
    const powerStripServer = this.getDeviceByName('Power Strip Server');
    for (let index = 1; index <= 4; index++) {
      const outlet = powerStripServer?.getChildEndpointById(`onOff${index}`);
      if (outlet?.getAttribute(OnOff, 'onOff', outlet.log) !== true) {
        await outlet?.setCluster(ElectricalPowerMeasurement, { activeCurrent: 0, activePower: 0 }, outlet.log);
      }
    }
    if (this.config.setUpdateInterval !== 0) {
      this.interval = setInterval(() => {
        fireAndForget(this.intervalHandler(), this.log, 'Error in interval handler');
      }, this.config.setUpdateInterval * 1000);
    }
    this.log.info(`Platform ${this.config.name} configured successfully`);
  }

  /**
   * This method can be overridden in the extended class. In this case always call super.onShutdown() to save the selects, run checkEndpointNumbers() and cleanup memory.
   * It is called when the platform is shutting down.
   * Use this method to clean up any resources.
   *
   * @param {string} [reason] - The reason for shutting down.
   */
  override async onShutdown(reason?: string): Promise<void> {
    await super.onShutdown(reason);
    this.log.info(`Shutting down platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);
    if (this.interval) clearInterval(this.interval);
    this.interval = undefined;
    if (this.config.throwShutdown) throw new Error('Throwing error in shutdown');
    this.log.info(`Platform ${this.config.name} shut down successfully`);
  }

  /**
   * Sets the logger level.
   *
   * @param {LogLevel} logLevel The new logger level.
   */
  // oxlint-disable-next-line typescript/require-await
  override async onChangeLoggerLevel(logLevel: LogLevel): Promise<void> {
    this.log.info(`Logger level set to: ${logLevel}`);
    for (const device of this.getDevices()) {
      device.log.logLevel = logLevel;
    }
  }

  /**
   * Called when a plugin config includes an action button or an action button with text field.
   *
   * @param {string} action The action triggered by the button in plugin config.
   * @param {string} value The value of the field of the action button.
   * @param {string} id The id of the schema associated with the action.
   *
   * @remarks
   * This method can be overridden in the extended class.
   *
   * Use this method to handle the action defined in the plugin schema:
   *  "addDevice": {
   *      "description": "Manually add a device that has not been discovered with mdns:",
   *      "type": "boolean",
   *      "buttonText": "ADD",      // The text on the button.
   *      "buttonField": "ADD",     // The text on the button. This is used when the action includes a text field.
   *      "buttonClose": false,     // optional, default is false. When true, the dialog will close after the action is sent.
   *      "buttonSave": false,      // optional, default is false. When true, the dialog will close and trigger the restart required after the action is sent.
   *      "textPlaceholder": "Enter the device IP address",   // optional: the placeholder text for the text field.
   *      "default": false
   *  },
   */
  override async onAction(action: string, value?: string, id?: string): Promise<void> {
    this.log.info(`Received action ${CYAN}${action}${nf}${value ? ' with ' + CYAN + value + nf : ''} ${id ? 'for schema ' + CYAN + id + nf : ''}`);
    if (action === 'turnOn') {
      this.log.info('Turning on all the devices');
      for (const device of this.getDevices()) {
        await device.setAttribute(BridgedDeviceBasicInformation, 'reachable', true, device.log);
        await device.setAttribute(OnOff, 'onOff', true, device.log);
      }
    }
    if (action === 'turnOff') {
      this.log.info('Turning off all the devices');
      for (const device of this.getDevices()) {
        await device.setAttribute(BridgedDeviceBasicInformation, 'reachable', true, device.log);
        await device.setAttribute(OnOff, 'onOff', false, device.log);
      }
    }
    if (action === 'turnOnDevice' && isValidString(value, 5)) {
      this.log.info(`Turning on the device ${CYAN}${value}${nf}`);
      const device = this.getDeviceByName(value);
      if (device) {
        await device.setAttribute(BridgedDeviceBasicInformation, 'reachable', true, device.log);
        await device.setAttribute(OnOff, 'onOff', true, device.log);
      } else {
        this.log.error(`Device ${CYAN}${value}${er} not found:`);
        for (const device of this.getDevices()) {
          this.log.info(`- device ${device.deviceName}`);
        }
      }
    }
    if (action === 'turnOffDevice' && isValidString(value, 5)) {
      this.log.info(`Turning off the device ${CYAN}${value}${nf}`);
      const device = this.getDeviceByName(value);
      if (device) {
        await device.setAttribute(BridgedDeviceBasicInformation, 'reachable', true, device.log);
        await device.setAttribute(OnOff, 'onOff', false, device.log);
      } else {
        this.log.error(`Device ${CYAN}${value}${er} not found:`);
        for (const device of this.getDevices()) {
          this.log.info(`- device ${device.deviceName}`);
        }
      }
    }
  }

  /**
   * Called by the Matterbridge frontend for plugin API requests.
   *
   * @param {string} method - HTTP method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
   * @param {string} [path] - Optional resource identifier.
   * @param {Record<string, unknown>} [query] - Optional query string parameters.
   * @param {unknown} [body] - Optional request body (for POST, PUT, PATCH).
   * @returns {Promise<unknown>} - A JSON-serializable value, or undefined to respond with 404.
   */
  // oxlint-disable-next-line typescript/require-await
  override async onFetch(method: string, path?: string, query?: Record<string, unknown>, body?: unknown): Promise<unknown> {
    this.log.debug(
      `The plugin ${CYAN}${this.name}${db} received onFetch ${CYAN}${method}${db} for path ${CYAN}${path ?? 'none'}${db} query ${CYAN}${JSON.stringify(query) ?? 'none'}${db} body ${CYAN}${JSON.stringify(body) ?? 'none'}${db}`,
    );
    if (method === 'GET' && path === 'info') return { plugin: this.name, type: this.type, version: this.version, deviceCount: this.getDevices().length, query: query ?? null };
    if (method === 'GET' && path === 'devices') return this.getDevices().map((device) => ({ name: device.deviceName, serialNumber: device.serialNumber }));
    if (method === 'POST' && path === 'resource') return { status: 'created', plugin: this.name };
    if (method === 'PUT' && path === 'resource') return { status: 'updated', plugin: this.name };
    if (method === 'PATCH' && path === 'resource') return { status: 'patched', plugin: this.name };
    if (method === 'DELETE' && path === 'resource') return {};
    return undefined;
  }

  /**
   * Called when the plugin config has been updated.
   *
   * @param {TestPlatformConfig} config The new plugin config.
   */
  // oxlint-disable-next-line typescript/require-await
  override async onConfigChanged(config: TestPlatformConfig): Promise<void> {
    this.log.info(`The config for plugin ${CYAN}${config.name}${nf} has been updated.`);
  }
}
