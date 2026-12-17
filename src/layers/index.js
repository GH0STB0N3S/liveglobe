// The list of layers, in the order the panel shows them.
import {quakes} from './quakes.js?v=18';
import {planes} from './planes.js?v=18';
import {alerts} from './alerts.js?v=18';
import {iss} from './iss.js?v=18';
import {outages} from './outages.js?v=18';

export const layers = [quakes, planes, alerts, iss, outages];
