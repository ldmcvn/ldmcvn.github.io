(function () {
  "use strict";

  // Faithful port of NIH NIDDK Body Weight Planner (Kevin D. Hall et al., The Lancet 2011)
  // Exact equations & constants from https://www.niddk.nih.gov/bwp services/*.js & controllers/*.js

  function numOr(val, fallback) {
    if (val === "" || val === null || val === undefined || typeof val === "boolean") {
      return fallback;
    }
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  function round1(x) {
    return Math.round(x * 10) / 10;
  }

  function addDaysStr(baseDate, deltaDays) {
    const dt = new Date(baseDate.getTime());
    dt.setDate(dt.getDate() + deltaDays);
    const m = dt.getMonth() + 1;
    const d = dt.getDate();
    const y = String(dt.getFullYear()).slice(-2);
    return `${m}/${d}/${y}`;
  }

  const PAL_MATRIX = {
    "Very Light|Very Light": 1.4,
    "Very Light|Light": 1.5,
    "Very Light|Moderate": 1.6,
    "Very Light|Heavy": 1.7,
    "Light|Very Light": 1.5,
    "Light|Light": 1.6,
    "Light|Moderate": 1.7,
    "Light|Heavy": 1.8,
    "Moderate|Very Light": 1.6,
    "Moderate|Light": 1.7,
    "Moderate|Moderate": 1.8,
    "Moderate|Heavy": 1.9,
    "Active|Very Light": 1.7,
    "Active|Light": 1.8,
    "Active|Moderate": 1.9,
    "Active|Heavy": 2.1,
    "Very Active|Very Light": 1.9,
    "Very Active|Light": 2.0,
    "Very Active|Moderate": 2.2,
    "Very Active|Heavy": 2.3,
  };

  const ACTIVITY_METS = [
    { id: "walk_light", name: "Đi bộ nhẹ (Light Walking)", met: 3.0 },
    { id: "walk_med", name: "Đi bộ vừa (Medium Walking)", met: 4.3 },
    { id: "walk_intense", name: "Đi bộ nhanh (Intense Walking)", met: 5.0 },
    { id: "run_light", name: "Chạy bộ nhẹ (Light Running)", met: 8.3 },
    { id: "run_med", name: "Chạy bộ vừa (Medium Running)", met: 12.8 },
    { id: "run_intense", name: "Chạy bộ nặng (Intense Running)", met: 19.0 },
    { id: "cycle_light", name: "Đạp xe nhẹ (Light Cycling)", met: 6.8 },
    { id: "cycle_med", name: "Đạp xe vừa (Medium Cycling)", met: 8.0 },
    { id: "cycle_intense", name: "Đạp xe nhanh (Intense Cycling)", met: 10.0 },
    { id: "swim", name: "Bơi lội (Swimming)", met: 8.0 },
  ];

  function Baseline(opts) {
    const o = opts || {};
    this.isMale = o.isMale !== undefined ? Boolean(o.isMale) : true;
    this.bfpCalc = o.bfpCalc !== undefined ? Boolean(o.bfpCalc) : true;
    this.rmrCalc = o.rmrCalc !== undefined ? Boolean(o.rmrCalc) : true;
    this.age = Math.max(1, Math.min(250, numOr(o.age, 23)));
    this.height = Math.max(0.1, Math.min(400, numOr(o.height, 180)));
    this.weight = Math.max(0.1, numOr(o.weight, 70));
    this.bfp = Math.max(0, Math.min(100, numOr(o.bfp, 18)));
    this.rmr = Math.max(100, numOr(o.rmr, 1708));
    this.pal = Math.max(1.0, numOr(o.pal, 1.6));
    this.carbIntakePct = Math.max(1, Math.min(100, numOr(o.carbIntakePct, 50.0)));
    this.sodium = Math.max(0, Math.min(50000, numOr(o.sodium, 4000.0)));
    this.delta_E = numOr(o.delta_E, 0);
    this.dECW = numOr(o.dECW, 0);
    this.glycogen = Math.max(0.01, numOr(o.glycogen, 0.5));
    if (this.bfpCalc) this.getBFP();
    if (this.rmrCalc) this.getRMR();
  }

  Baseline.prototype.cloneWithDeltaE = function (deltaE) {
    return new Baseline({
      isMale: this.isMale,
      bfpCalc: false,
      rmrCalc: false,
      age: this.age,
      height: this.height,
      weight: this.weight,
      bfp: this.bfp,
      rmr: this.rmr,
      pal: this.pal,
      carbIntakePct: this.carbIntakePct,
      sodium: this.sodium,
      delta_E: numOr(deltaE, 0),
      dECW: this.dECW,
      glycogen: this.glycogen,
    });
  };

  Baseline.prototype.getNewAct = function (intervention) {
    return intervention && intervention.getAct(this);
  };

  Baseline.prototype.getBMI = function () {
    return this.weight / Math.pow(this.height / 100.0, 2.0);
  };

  Baseline.prototype.getNewBMI = function (newWeight) {
    return newWeight / Math.pow(this.height / 100.0, 2.0);
  };

  Baseline.prototype.getHealthyWeightRange = function () {
    const hM = this.height / 100.0;
    return {
      low: Math.round(18.5 * hM * hM),
      high: Math.round(25.0 * hM * hM),
    };
  };

  Baseline.prototype.getBFP = function () {
    if (this.bfpCalc) {
      if (this.isMale) {
        this.bfp = 0.14 * this.age + 37.31 * Math.log(this.getBMI()) - 103.94;
      } else {
        this.bfp = 0.14 * this.age + 39.96 * Math.log(this.getBMI()) - 102.01;
      }
      this.bfp = Math.max(0.0, Math.min(60.0, this.bfp));
    }
    return this.bfp;
  };

  Baseline.prototype.setCalculatedBFP = function (bfpcalc) {
    this.bfp = this.getBFP();
    this.bfpCalc = Boolean(bfpcalc);
  };

  Baseline.prototype.getRMR = function () {
    if (this.rmrCalc) {
      if (this.isMale) {
        this.rmr = 9.99 * this.weight + 625.0 * (this.height / 100.0) - 4.92 * this.age + 5.0;
      } else {
        this.rmr = 9.99 * this.weight + 625.0 * (this.height / 100.0) - 4.92 * this.age - 161.0;
      }
    }
    return this.rmr;
  };

  Baseline.prototype.setCalculatedRMR = function (rmrcalc) {
    this.rmr = this.getRMR();
    this.rmrCalc = Boolean(rmrcalc);
  };

  Baseline.prototype.getNewRMR = function (newWeight, day) {
    const adjAge = this.age + numOr(day, 0) / 365.0;
    if (this.isMale) {
      return 9.99 * newWeight + 625.0 * (this.height / 100.0) - 4.92 * adjAge + 5.0;
    }
    return 9.99 * newWeight + 625.0 * (this.height / 100.0) - 4.92 * adjAge - 161.0;
  };

  Baseline.prototype.getMaintCals = function () {
    return this.pal * this.getRMR();
  };

  Baseline.prototype.getTEE = function () {
    return this.pal * this.getRMR();
  };

  Baseline.prototype.getActivityExpenditure = function () {
    return this.getTEE() - this.getRMR();
  };

  Baseline.prototype.getActivityParam = function () {
    return (0.9 * this.getRMR() * this.pal - this.getRMR()) / this.weight;
  };

  Baseline.prototype.getFatWeight = function () {
    return (this.weight * this.getBFP()) / 100.0;
  };

  Baseline.prototype.getLeanWeight = function () {
    return this.weight - this.getFatWeight();
  };

  Baseline.prototype.getBodyComposition = function () {
    return [this.getFatWeight(), this.getLeanWeight(), this.dECW];
  };

  Baseline.prototype.getK = function () {
    return (
      0.76 * this.getMaintCals() -
      this.delta_E -
      22.0 * this.getLeanWeight() -
      3.2 * this.getFatWeight() -
      this.getActivityParam() * this.weight
    );
  };

  Baseline.prototype.getECW = function () {
    if (this.isMale) {
      return 0.025 * this.age + 9.57 * this.height + 0.191 * this.weight - 12.4;
    }
    return -4.0 + 5.98 * this.height + 0.167 * this.weight;
  };

  Baseline.prototype.getNewECW = function (days, newWeight) {
    if (this.isMale) {
      return 0.025 * (this.age + numOr(days, 0) / 365.0) + 9.57 * this.height + 0.191 * newWeight - 12.4;
    }
    return -4.0 + 5.98 * this.height + 0.167 * newWeight;
  };

  Baseline.prototype.proportionalSodium = function (newCals) {
    const maint = this.getMaintCals();
    return maint > 0 ? (this.sodium * Math.max(0, numOr(newCals, 0))) / maint : this.sodium;
  };

  Baseline.prototype.getCarbsIn = function () {
    return (this.carbIntakePct / 100.0) * this.getMaintCals();
  };

  Baseline.prototype.getGlycogenH2O = function (newGlycogen) {
    return 3.7 * (newGlycogen - this.glycogen);
  };

  Baseline.prototype.getTherm = function () {
    return 0.14 * this.getTEE();
  };

  Baseline.prototype.getNewWeight = function (fat, lean, glycogen, deltaECW) {
    return fat + lean + this.getGlycogenH2O(glycogen) + deltaECW;
  };

  Baseline.prototype.getNewWeightFromBodyModel = function (bodyModel) {
    return bodyModel.fat + bodyModel.lean + this.getGlycogenH2O(bodyModel.glycogen) + bodyModel.decw;
  };

  Baseline.prototype.glycogenEquation = function (caloricIntake) {
    const carbsIn = this.getCarbsIn();
    if (carbsIn <= 0) return this.glycogen;
    return this.glycogen * Math.sqrt(Math.max(0, ((this.carbIntakePct / 100.0) * caloricIntake) / carbsIn));
  };

  Baseline.prototype.deltaECWEquation = function (caloricIntake) {
    const maint = this.getMaintCals();
    const carbsIn = this.getCarbsIn();
    if (maint <= 0 || carbsIn <= 0) return 0;
    return (
      ((this.sodium / maint + (4000.0 * this.carbIntakePct) / (100.0 * carbsIn)) * caloricIntake -
        (this.sodium + 4000.0)) /
      3000.0
    );
  };

  Baseline.prototype.getStableWeight = function (fat, lean, caloricIntake) {
    const newGlycogen = this.glycogenEquation(caloricIntake);
    const glycogenH2O = this.getGlycogenH2O(newGlycogen);
    const deltaECW = this.deltaECWEquation(caloricIntake);
    return fat + lean + glycogenH2O + deltaECW;
  };

  Baseline.prototype.getNewTEE = function (bodyModel, dailyParams) {
    return bodyModel.getTEE(this, dailyParams);
  };

  function BodyChange(df, dl, dg, dDecw, dtherm) {
    this.df = numOr(df, 0);
    this.dl = numOr(dl, 0);
    this.dg = numOr(dg, 0);
    this.dDecw = numOr(dDecw, 0);
    this.dtherm = numOr(dtherm, 0);
  }

  function DailyParams(calories, carbpercent, sodium, actparam) {
    this.calories = Math.max(0, numOr(calories, 0));
    this.carbpercent = Math.max(0, Math.min(100, numOr(carbpercent, 0)));
    this.sodium = Math.max(0, numOr(sodium, 0));
    this.actparam = Math.max(0, numOr(actparam, 0));
    this.flag = false;
    this.ramped = false;
  }

  DailyParams.createFromBaseline = function (baseline) {
    return new DailyParams(
      baseline.getMaintCals(),
      baseline.carbIntakePct,
      baseline.sodium,
      baseline.getActivityParam()
    );
  };

  DailyParams.createFromIntervention = function (intervention, baseline) {
    return new DailyParams(
      intervention.calories,
      intervention.carbinpercent,
      intervention.sodium,
      intervention.getAct(baseline)
    );
  };

  DailyParams.avg = function (dp1, dp2) {
    return new DailyParams(
      (dp1.calories + dp2.calories) / 2.0,
      (dp1.carbpercent + dp2.carbpercent) / 2.0,
      (dp1.sodium + dp2.sodium) / 2.0,
      (dp1.actparam + dp2.actparam) / 2.0
    );
  };

  DailyParams.prototype.getCarbIntake = function () {
    return (this.carbpercent / 100.0) * this.calories;
  };

  DailyParams.prototype.makeCaloricCopy = function (deltaCal) {
    return new DailyParams(
      Math.max(0, this.calories + numOr(deltaCal, 0)),
      this.carbpercent,
      this.sodium,
      this.actparam
    );
  };

  DailyParams.makeparamtrajectory = function (baseline, int1, int2, simlength) {
    const maintcals = baseline.getMaintCals();
    const carbinp = baseline.carbIntakePct;
    const act = baseline.getActivityParam();
    const Na = baseline.sodium;
    const paramtraj = [DailyParams.createFromBaseline(baseline)];

    const noeffect1 = !int1.on || (int1.day > simlength && !int1.rampon);
    const noeffect2 = !int2.on || (int2.day > simlength && !int2.rampon);
    const noeffect = noeffect1 && noeffect2;
    const sameday = int1.day === int2.day;
    const oneon = (int1.on && !int2.on) || (!int1.on && int2.on);
    const bothon = int1.on && int2.on;

    if (noeffect) {
      for (let i = 1; i < simlength; i++) {
        paramtraj.push(DailyParams.createFromBaseline(baseline));
      }
    } else if (oneon || (bothon && sameday && int2.rampon)) {
      const iv = oneon ? (int1.on ? int1 : int2) : int2;
      if (iv.rampon) {
        const rampEnd = Math.min(iv.day, simlength);
        for (let i = 1; i < rampEnd; i++) {
          const r = i / iv.day;
          const dp = new DailyParams(
            maintcals + r * (iv.calories - maintcals),
            carbinp + r * (iv.carbinpercent - carbinp),
            Na + r * (iv.sodium - Na),
            act + r * (iv.getAct(baseline) - act)
          );
          dp.ramped = true;
          paramtraj.push(dp);
        }
        for (let i = iv.day; i < simlength; i++) {
          paramtraj.push(DailyParams.createFromIntervention(iv, baseline));
        }
      } else {
        const preEnd = Math.min(iv.day, simlength);
        for (let i = 1; i < preEnd; i++) {
          paramtraj.push(DailyParams.createFromBaseline(baseline));
        }
        for (let i = iv.day; i < simlength; i++) {
          paramtraj.push(DailyParams.createFromIntervention(iv, baseline));
        }
      }
    } else {
      const first = int1.day <= int2.day ? int1 : int2;
      const second = int1.day <= int2.day ? int2 : int1;
      const firstEnd = Math.min(first.day, simlength);

      if (first.rampon) {
        for (let i = 1; i < firstEnd; i++) {
          const r = i / first.day;
          const dp = new DailyParams(
            maintcals + r * (first.calories - maintcals),
            carbinp + r * (first.carbinpercent - carbinp),
            Na + r * (first.sodium - Na),
            act + r * (first.getAct(baseline) - act)
          );
          dp.ramped = true;
          paramtraj.push(dp);
        }
      } else {
        for (let i = 1; i < firstEnd; i++) {
          paramtraj.push(DailyParams.createFromBaseline(baseline));
        }
      }

      if (second.rampon && second.day > first.day) {
        const midEnd = Math.min(second.day, simlength);
        for (let i = first.day; i < midEnd; i++) {
          const r = (i - first.day) / (second.day - first.day);
          const dp = new DailyParams(
            first.calories + r * (second.calories - first.calories),
            first.carbinpercent + r * (second.carbinpercent - first.carbinpercent),
            first.sodium + r * (second.sodium - first.sodium),
            first.getAct(baseline) + r * (second.getAct(baseline) - first.getAct(baseline))
          );
          dp.ramped = true;
          paramtraj.push(dp);
        }
      } else {
        const endFirst = Math.min(second.day, simlength);
        for (let i = first.day; i < endFirst; i++) {
          paramtraj.push(DailyParams.createFromIntervention(first, baseline));
        }
      }

      if (simlength > second.day) {
        for (let i = second.day; i < simlength; i++) {
          paramtraj.push(DailyParams.createFromIntervention(second, baseline));
        }
      }
    }
    return paramtraj;
  };

  function BodyModel(fat, lean, glycogen, decw, therm) {
    this.fat = numOr(fat, 0);
    this.lean = numOr(lean, 0);
    this.glycogen = numOr(glycogen, 0);
    this.decw = numOr(decw, 0);
    this.therm = numOr(therm, 0);
  }

  BodyModel.createFromBaseline = function (baseline) {
    return new BodyModel(
      baseline.getFatWeight(),
      baseline.getLeanWeight(),
      baseline.glycogen,
      baseline.dECW,
      baseline.getTherm()
    );
  };

  BodyModel.projectFromBaseline = function (baseline, dailyParams, simlength) {
    let loop = BodyModel.createFromBaseline(baseline);
    for (let i = 0; i < simlength; i++) {
      loop = BodyModel.RungeKatta(loop, baseline, dailyParams);
    }
    return loop;
  };

  BodyModel.projectFromBaselineViaIntervention = function (baseline, iv, simlength) {
    const dp = DailyParams.createFromIntervention(iv, baseline);
    return BodyModel.projectFromBaseline(baseline, dp, simlength);
  };

  BodyModel.prototype.getWeight = function (baseline) {
    return this.fat + this.lean + baseline.getGlycogenH2O(this.glycogen) + this.decw;
  };

  BodyModel.prototype.getFatFree = function (baseline) {
    return this.getWeight(baseline) - this.fat;
  };

  BodyModel.prototype.getFatPercent = function (baseline) {
    const w = this.getWeight(baseline);
    return w > 0 ? (this.fat / w) * 100.0 : 0;
  };

  BodyModel.prototype.getBMI = function (baseline) {
    return baseline.getNewBMI(this.getWeight(baseline));
  };

  BodyModel.prototype.getp = function () {
    return 1.990762711864407 / (1.990762711864407 + Math.max(0.01, this.fat));
  };

  BodyModel.prototype.carbflux = function (baseline, dp) {
    const k_carb = baseline.getCarbsIn() / Math.pow(baseline.glycogen, 2.0);
    return dp.getCarbIntake() - k_carb * Math.pow(this.glycogen, 2.0);
  };

  BodyModel.prototype.Na_imbal = function (baseline, dp) {
    return (
      dp.sodium -
      baseline.sodium -
      3000.0 * this.decw -
      4000.0 * (1.0 - dp.getCarbIntake() / baseline.getCarbsIn())
    );
  };

  BodyModel.prototype.getExpend = function (baseline, dp) {
    const TEF = 0.1 * dp.calories;
    const weight = baseline.getNewWeightFromBodyModel(this);
    return baseline.getK() + 22.0 * this.lean + 3.2 * this.fat + dp.actparam * weight + this.therm + TEF;
  };

  BodyModel.prototype.getTEE = function (baseline, dp) {
    const p = this.getp();
    const calin = dp.calories;
    const carbflux = this.carbflux(baseline, dp);
    const Expend = this.getExpend(baseline, dp);
    const num = Expend + (calin - carbflux) * (((1.0 - p) * 180.0) / 9440.0 + (p * 230.0) / 1807.0);
    const den = 1.0 + (p * 230.0) / 1807.0 + ((1.0 - p) * 180.0) / 9440.0;
    return num / den;
  };

  BodyModel.prototype.dt = function (baseline, dp) {
    const p = this.getp();
    const cf = this.carbflux(baseline, dp);
    const tee = this.getTEE(baseline, dp);
    const dE = dp.calories - tee - cf;
    return new BodyChange(
      ((1.0 - p) * dE) / 9440.0,
      (p * dE) / 1807.0,
      cf / 4180.0,
      this.Na_imbal(baseline, dp) / 3220.0,
      (0.14 * dp.calories - this.therm) / 14.0
    );
  };

  BodyModel.prototype.addchange = function (bc, tstep) {
    return new BodyModel(
      this.fat + tstep * bc.df,
      this.lean + tstep * bc.dl,
      this.glycogen + tstep * bc.dg,
      this.decw + tstep * bc.dDecw,
      this.therm + tstep * bc.dtherm
    );
  };

  BodyModel.Euler = function (bm, baseline, dp) {
    const dt1 = bm.dt(baseline, dp);
    return bm.addchange(dt1, 1.0);
  };

  BodyModel.RungeKatta = function (bm, baseline, dp) {
    const dt1 = bm.dt(baseline, dp);
    const dt2 = bm.addchange(dt1, 0.5).dt(baseline, dp);
    const dt3 = bm.addchange(dt2, 0.5).dt(baseline, dp);
    const dt4 = bm.addchange(dt3, 1.0).dt(baseline, dp);
    const avg = new BodyChange(
      (dt1.df + 2 * dt2.df + 2 * dt3.df + dt4.df) / 6.0,
      (dt1.dl + 2 * dt2.dl + 2 * dt3.dl + dt4.dl) / 6.0,
      (dt1.dg + 2 * dt2.dg + 2 * dt3.dg + dt4.dg) / 6.0,
      (dt1.dDecw + 2 * dt2.dDecw + 2 * dt3.dDecw + dt4.dDecw) / 6.0,
      (dt1.dtherm + 2 * dt2.dtherm + 2 * dt3.dtherm + dt4.dtherm) / 6.0
    );
    return bm.addchange(avg, 1.0);
  };

  BodyModel.RungeKattaAveraged = function (bm, baseline, dp1, dp2) {
    const midDp = dp2.ramped ? dp2 : DailyParams.avg(dp1, dp2);
    const dt1 = bm.dt(baseline, dp1);
    const dt2 = bm.addchange(dt1, 0.5).dt(baseline, midDp);
    const dt3 = bm.addchange(dt2, 0.5).dt(baseline, midDp);
    const dt4 = bm.addchange(dt3, 1.0).dt(baseline, dp2);
    const avg = new BodyChange(
      (dt1.df + 2 * dt2.df + 2 * dt3.df + dt4.df) / 6.0,
      (dt1.dl + 2 * dt2.dl + 2 * dt3.dl + dt4.dl) / 6.0,
      (dt1.dg + 2 * dt2.dg + 2 * dt3.dg + dt4.dg) / 6.0,
      (dt1.dDecw + 2 * dt2.dDecw + 2 * dt3.dDecw + dt4.dDecw) / 6.0,
      (dt1.dtherm + 2 * dt2.dtherm + 2 * dt3.dtherm + dt4.dtherm) / 6.0
    );
    return bm.addchange(avg, 1.0);
  };

  BodyModel.prototype.cals4balance = function (baseline, act) {
    const weight = this.getWeight(baseline);
    const Expend_no_food = baseline.getK() + 22.0 * this.lean + 3.2 * this.fat + act * weight;
    const p = this.getp();
    const p_d = 1.0 + (p * 230.0) / 1807.0 + ((1.0 - p) * 180.0) / 9440.0;
    const p_n = ((1.0 - p) * 180.0) / 9440.0 + (p * 230.0) / 1807.0;
    return Expend_no_food / (p_d - p_n - 0.24);
  };

  function Intervention(day, calories, carbinpercent, actchangepercent, sodium) {
    this.calories = Math.max(0, numOr(calories, 2200));
    this.carbinpercent = Math.max(0, Math.min(100, numOr(carbinpercent, 50.0)));
    this.sodium = Math.max(0, Math.min(50000, numOr(sodium, 4000.0)));
    this.on = true;
    this.rampon = false;
    this.actchangepercent = Math.max(-100, Math.min(500, numOr(actchangepercent, 0.0)));
    this.day = Math.max(1, Math.round(numOr(day, 1)));
  }

  Intervention.prototype.getAct = function (baseline) {
    return baseline.getActivityParam() * (1.0 + this.actchangepercent / 100.0);
  };

  Intervention.prototype.setproportionalsodium = function (baseline) {
    this.sodium = baseline.proportionalSodium(this.calories);
  };

  Intervention.forgoal = function (baseline, goalwt, goaltime, actchangepercent, mincals, eps) {
    const iv = new Intervention(1, mincals, baseline.carbIntakePct, actchangepercent, baseline.sodium);
    iv.setproportionalsodium(baseline);

    if (Math.abs(baseline.weight - goalwt) < 0.02 && actchangepercent === 0) {
      iv.calories = baseline.getMaintCals();
      iv.setproportionalsodium(baseline);
      return iv;
    }

    const starv = BodyModel.projectFromBaselineViaIntervention(baseline, iv, goaltime);
    const starvwt = Math.max(0, starv.getWeight(baseline));
    if (Math.abs(starvwt - goalwt) < eps || goalwt <= starvwt) {
      throw new Error("Mục tiêu cân nặng hoặc thời gian không khả thi về mặt sinh lý.");
    }

    let checkcals = mincals;
    let calstep = 200.0;
    let holdcals = mincals;
    let error = Infinity;
    let guard = 0;
    let negErrCount = 0;

    do {
      guard++;
      holdcals = checkcals;
      checkcals += calstep;
      iv.calories = checkcals;
      iv.setproportionalsodium(baseline);
      const testbc = BodyModel.projectFromBaselineViaIntervention(baseline, iv, goaltime);
      const testwt = testbc.getWeight(baseline);
      if (testwt < 0) {
        negErrCount++;
        if (negErrCount > 10) {
          throw new Error("Mục tiêu vượt giới hạn mô phỏng.");
        }
      }
      error = Math.abs(goalwt - testwt);
      if (error > eps && testwt > goalwt) {
        calstep /= 2.0;
        checkcals = holdcals;
      }
    } while (error > eps && guard < 200);

    return iv;
  };

  function computeActivityChangePct(baseline, items) {
    const baseAct = baseline && typeof baseline.getActivityParam === "function" ? baseline.getActivityParam() : 0;
    if (baseAct <= 0 || !Array.isArray(items) || items.length === 0) return 0;

    let metTotal = 0;
    for (const it of items) {
      if (!it) continue;
      const sign = Number(it.sign) < 0 ? -1 : 1;
      const met = numOr(it.met, 0);
      const durationMin = Math.max(0, numOr(it.durationMin, 0));
      const frequency = Math.max(0, numOr(it.frequency, 0));
      const perDays = numOr(it.perDays, 7) <= 1 ? 1 : 7;
      if (met <= 1 || durationMin <= 0 || frequency <= 0) continue;
      metTotal += sign * (met - 1) * (durationMin / 60.0) * (frequency / perDays);
    }

    let pct = (metTotal / baseAct) * 100.0;
    if (pct < -100) pct = -100;
    if (pct > 500) pct = 500;
    const truncated = Math.trunc(pct);
    return truncated === 0 ? 0 : truncated;
  }

  function runTrajectory(baseline, iv1, iv2, simLength, uncertaintyPct, startDate) {
    const uPct = Math.max(0, numOr(uncertaintyPct, 0));
    const calSpread = (baseline.getMaintCals() * uPct) / 100.0;
    const upperBase = baseline.cloneWithDeltaE(calSpread);
    const lowerBase = baseline.cloneWithDeltaE(-calSpread);

    const paramtraj = DailyParams.makeparamtrajectory(baseline, iv1, iv2, simLength);
    let b = BodyModel.createFromBaseline(baseline);
    let u = BodyModel.createFromBaseline(upperBase);
    let l = BodyModel.createFromBaseline(lowerBase);

    const rows = [];
    const baseDt = startDate || new Date();

    const pushRow = (dayIdx, bm, um, lm, dp) => {
      const wt = round1(bm.getWeight(baseline));
      const uWt = round1(um.getWeight(upperBase));
      const lWt = round1(lm.getWeight(lowerBase));
      const uBfp = round1(um.getFatPercent(upperBase));
      const lBfp = round1(lm.getFatPercent(lowerBase));
      rows.push({
        day: dayIdx,
        dateStr: addDaysStr(baseDt, dayIdx),
        weight: wt,
        highWeight: Math.max(uWt, lWt),
        lowWeight: Math.min(uWt, lWt),
        bfp: round1(bm.getFatPercent(baseline)),
        highBfp: Math.max(uBfp, lBfp),
        lowBfp: Math.min(uBfp, lBfp),
        bmi: round1(bm.getBMI(baseline)),
        fat: round1(bm.fat),
        ffm: round1(bm.getFatFree(baseline)),
        intake: Math.round(dp.calories),
        expenditure: Math.round(bm.getTEE(baseline, dp)),
      });
    };

    pushRow(0, b, u, l, paramtraj[0]);
    for (let i = 1; i < simLength; i++) {
      const dp = paramtraj[i];
      b = BodyModel.RungeKatta(b, baseline, dp);
      u = BodyModel.RungeKatta(u, upperBase, dp);
      l = BodyModel.RungeKatta(l, lowerBase, dp);
      pushRow(i, b, u, l, dp);
    }

    const csvLines = [
      "Day,Date,Weight (kg),Upper Weight (kg),Lower Weight (kg),Body Fat %,Upper Body Fat %,Lower Body Fat %,BMI,Fat Mass (kg),Fat Free Mass (kg),Intake (kcal),Expenditure (kcal)",
    ];
    for (const r of rows) {
      csvLines.push(
        [
          r.day,
          r.dateStr,
          r.weight,
          r.highWeight,
          r.lowWeight,
          r.bfp,
          r.highBfp,
          r.lowBfp,
          r.bmi,
          r.fat,
          r.ffm,
          r.intake,
          r.expenditure,
        ].join(",")
      );
    }

    return {
      initial: {
        weight: rows[0].weight,
        bfp: round1(baseline.getBFP()),
        bmi: rows[0].bmi,
        rmr: Math.round(baseline.getRMR()),
        maintCals: Math.round(baseline.getMaintCals()),
      },
      final: {
        weight: rows[rows.length - 1].weight,
        bfp: rows[rows.length - 1].bfp,
        bmi: rows[rows.length - 1].bmi,
      },
      healthyWeightRange: baseline.getHealthyWeightRange(),
      warnings: [],
      rows,
      csv: csvLines.join("\r\n"),
    };
  }

  function appendBmiWarnings(sim, baseline) {
    const hw = sim.healthyWeightRange;
    if (sim.final.bmi < 18.5 && sim.final.weight < sim.initial.weight) {
      sim.warnings.push(
        `Lưu ý BMI: Cân nặng dự kiến đạt BMI < 18.5 (thiếu cân). Khoảng cân nặng khỏe mạnh cho chiều cao ${baseline.height} cm là ${hw.low}–${hw.high} kg.`
      );
    } else if (sim.final.bmi > 25 && sim.final.weight > sim.initial.weight) {
      sim.warnings.push(
        `Lưu ý BMI: Cân nặng dự kiến đạt BMI > 25 (thừa cân). Khoảng cân nặng khỏe mạnh cho chiều cao ${baseline.height} cm là ${hw.low}–${hw.high} kg.`
      );
    }
  }

  function simulateGoalWeight(params) {
    const p = params || {};
    const baseline = new Baseline(p.baseline);
    const goalWt = numOr(p.goalWeight, baseline.weight);
    const goalTime = Math.max(1, Math.round(numOr(p.goalTime, 180)));
    const goalActChg = numOr(p.goalActChangePct, 0);
    const maintActChg = numOr(p.maintActChangePct, 0);
    const simLength = Math.max(goalTime + 1, Math.round(numOr(p.simLength, 365)));

    const goalIv = Intervention.forgoal(baseline, goalWt, goalTime, goalActChg, 0.0, 0.001);
    const goalBc = BodyModel.projectFromBaselineViaIntervention(baseline, goalIv, goalTime + 1);

    let goalMaintCals;
    if (Math.abs(goalWt - baseline.weight) < 0.02 && maintActChg === 0) {
      goalMaintCals = baseline.getMaintCals();
    } else {
      const maintAct = baseline.getActivityParam() * (1.0 + maintActChg / 100.0);
      goalMaintCals = goalBc.cals4balance(baseline, maintAct);
    }

    if (goalMaintCals < 0) {
      throw new Error("Mức thay đổi vận động khi duy trì dẫn tới năng lượng duy trì âm. Vui lòng điều chỉnh lại.");
    }

    const maintIv = new Intervention(goalTime + 1, Math.max(0, goalMaintCals), baseline.carbIntakePct, maintActChg);
    maintIv.setproportionalsodium(baseline);

    const sim = runTrajectory(baseline, goalIv, maintIv, simLength, p.uncertaintyPct, p.startDate);
    sim.maintCals = Math.round(baseline.getMaintCals());
    sim.goalCals = Math.round(goalIv.calories);
    sim.goalMaintCals = Math.round(goalMaintCals);

    if (Math.abs(goalWt - baseline.weight) >= 0.02 && (goalIv.calories < 1000 || goalMaintCals < 1000)) {
      sim.warnings.push(
        "Cảnh báo dinh dưỡng (NIH): Mức nạp dưới 1.000 kcal/ngày không đảm bảo đủ vi chất dinh dưỡng. Hãy tăng thời gian đạt mục tiêu hoặc điều chỉnh vận động."
      );
    }
    appendBmiWarnings(sim, baseline);
    return sim;
  }

  function simulateLifestyle(params) {
    const p = params || {};
    const baseline = new Baseline(p.baseline);
    const simLength = Math.max(10, Math.round(numOr(p.simLength, 365)));

    const c1 = p.change1 || {};
    const iv1 = new Intervention(
      Math.min(simLength, Math.max(1, Math.round(numOr(c1.day, 90)))),
      numOr(c1.calories, 2000),
      numOr(c1.carbPct, baseline.carbIntakePct),
      numOr(c1.actChangePct, 0),
      baseline.sodium
    );
    iv1.on = c1.on !== false;
    iv1.rampon = Boolean(c1.rampon);
    if (c1.sodiumAuto !== false) iv1.setproportionalsodium(baseline);
    else iv1.sodium = Math.max(0, numOr(c1.sodium, baseline.sodium));

    const c2 = p.change2 || {};
    const iv2 = new Intervention(
      Math.min(simLength, Math.max(1, Math.round(numOr(c2.day, 180)))),
      numOr(c2.calories, 2500),
      numOr(c2.carbPct, baseline.carbIntakePct),
      numOr(c2.actChangePct, 0),
      baseline.sodium
    );
    iv2.on = c2.on !== false;
    iv2.rampon = Boolean(c2.rampon);
    if (c2.sodiumAuto !== false) iv2.setproportionalsodium(baseline);
    else iv2.sodium = Math.max(0, numOr(c2.sodium, baseline.sodium));

    const sim = runTrajectory(baseline, iv1, iv2, simLength, p.uncertaintyPct, p.startDate);
    sim.maintCals = Math.round(baseline.getMaintCals());

    if ((iv1.on && iv1.calories < 1000) || (iv2.on && iv2.calories < 1000)) {
      sim.warnings.push(
        "Cảnh báo dinh dưỡng (NIH): Mức nạp dưới 1.000 kcal/ngày không đảm bảo đủ vi chất dinh dưỡng. Hãy cân nhắc mức calo an toàn hơn."
      );
    }
    appendBmiWarnings(sim, baseline);
    return sim;
  }

  const exported = {
    Baseline,
    BodyChange,
    DailyParams,
    BodyModel,
    Intervention,
    PAL_MATRIX,
    ACTIVITY_METS,
    computeActivityChangePct,
    simulateGoalWeight,
    simulateLifestyle,
    numOr,
  };

  if (typeof window !== "undefined") {
    window.HallBWP = exported;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = exported;
  }
})();
