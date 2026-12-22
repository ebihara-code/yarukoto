/* hts_engine API で合成する小さな道具。1回目：長さと高さを書き出す。2回目：高さの直し（対数の足し算）を入れて音を作る
   htsay <voice> <label> <meta出力> <raw出力 または -> <speed> <gv_spectrum> <gv_f0> [直しのファイル] */
#include <stdio.h>
#include <stdlib.h>
#include "HTS_engine.h"
int main(int c,char**v){
  HTS_Engine e; char*fn[1]; size_t i,j,f,n; FILE*o;
  if(c<8) return 2;
  HTS_Engine_initialize(&e); fn[0]=v[1]; if(!HTS_Engine_load(&e,fn,1)) return 3;
  HTS_Engine_set_speed(&e,atof(v[5])); HTS_Engine_set_gv_weight(&e,0,atof(v[6])); HTS_Engine_set_gv_weight(&e,1,atof(v[7]));
  if(getenv("ALIGN")) HTS_Engine_set_phoneme_alignment_flag(&e,TRUE);   /* ラベルに書いた時刻どおりの長さにする */
  if(!HTS_Engine_generate_state_sequence_from_fn(&e,v[2])) return 4;
  if(!HTS_Engine_generate_parameter_sequence(&e)) return 5;
  HTS_PStream*p=&e.pss.pstream[1]; n=e.pss.total_frame;
  if(c>8){ FILE*d=fopen(v[8],"r"); double x; if(!d) return 6; for(f=0,j=0;f<n;f++){ if(fscanf(d,"%lf",&x)!=1) return 7; if(p->msd_flag[f]) p->par[j++][0]+=x; } fclose(d); }
  o=fopen(v[3],"w"); size_t ns=HTS_Engine_get_nstate(&e), tot=HTS_Engine_get_total_state(&e);
  fprintf(o,"fperiod %lu sr %lu frames %lu\n",(unsigned long)HTS_Engine_get_fperiod(&e),(unsigned long)HTS_Engine_get_sampling_frequency(&e),(unsigned long)n);
  for(i=0;i<tot;i+=ns){ size_t s=0; for(j=0;j<ns;j++) s+=HTS_Engine_get_state_duration(&e,i+j); fprintf(o,"d %lu\n",(unsigned long)s); }
  for(f=0,j=0;f<n;f++) fprintf(o,"f %.6f\n",p->msd_flag[f]?p->par[j++][0]:0.0);
  fclose(o);
  if(v[4][0]!='-'){
    if(!HTS_Engine_generate_sample_sequence(&e)) return 8;
    o=fopen(v[4],"wb"); n=HTS_Engine_get_nsamples(&e); for(i=0;i<n;i++){ double x=HTS_Engine_get_generated_speech(&e,i); float y=(float)(x/32768.0); fwrite(&y,4,1,o);} fclose(o);
  }
  HTS_Engine_refresh(&e); HTS_Engine_clear(&e); return 0;
}
