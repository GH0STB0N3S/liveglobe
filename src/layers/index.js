// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=22';
import {planes} from './planes.js?v=22';
import {alerts} from './alerts.js?v=22';
import {iss} from './iss.js?v=22';
import {outages} from './outages.js?v=22';

export const layers = [quakes, planes, alerts, iss, outages];
