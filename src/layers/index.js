// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=39';
import {planes} from './planes.js?v=39';
import {alerts} from './alerts.js?v=39';
import {iss} from './iss.js?v=39';
import {outages} from './outages.js?v=39';

export const layers = [quakes, planes, alerts, iss, outages];
