// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=42';
import {planes} from './planes.js?v=42';
import {alerts} from './alerts.js?v=42';
import {iss} from './iss.js?v=42';
import {outages} from './outages.js?v=42';

export const layers = [quakes, planes, alerts, iss, outages];
