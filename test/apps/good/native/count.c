extern void __stack_chk_fail(void); long __stack_chk_guard=1; int count(int a){volatile char b[64]; for(int i=0;i<64;i++)b[i]=a; return b[a&63];}
