// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=11';
import {planes} from './planes.js?v=11';
import {alerts} from './alerts.js?v=11';
import {iss} from './iss.js?v=11';
import {outages} from './outages.js?v=11';

export const layers = [quakes, planes, alerts, iss, outages];
