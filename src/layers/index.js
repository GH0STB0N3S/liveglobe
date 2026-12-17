// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=49';
import {planes} from './planes.js?v=49';
import {alerts} from './alerts.js?v=49';
import {iss} from './iss.js?v=49';
import {outages} from './outages.js?v=49';

export const layers = [quakes, planes, alerts, iss, outages];
